import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

// PWA checks: manifest, icons, service worker, offline shell.
// Runs against the dev server like the other e2e specs (Chromium only: SW + CDP offline).

test.describe("PWA", () => {
  // A fresh database (as in CI) shows the first-run onboarding dialog, which blocks clicks. Skip it whenever it appears.
  test.beforeEach(async ({ page }) => {
    await page.addLocatorHandler(page.getByTestId("dialog-onboarding"), async () => {
      await page.getByTestId("button-onboarding-skip").click();
    });
  });

  test("head has manifest and install meta", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
    await expect(page.locator('meta[name="theme-color"]')).toHaveCount(1);
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute("content", "yes");
    const viewport = await page.locator('meta[name="viewport"]').getAttribute("content");
    expect(viewport).not.toContain("maximum-scale");
  });

  test("manifest is valid and its icons load", async ({ request }) => {
    const res = await request.get("/manifest.webmanifest");
    expect(res.ok()).toBeTruthy();
    const m = await res.json();
    expect(m.name).toBeTruthy();
    expect(m.short_name).toBeTruthy();
    expect(m.start_url).toBeTruthy();
    expect(["standalone", "fullscreen", "minimal-ui"]).toContain(m.display);
    const sizes = m.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
    expect(m.icons.some((i: { purpose?: string }) => i.purpose?.includes("maskable"))).toBe(true);
    for (const icon of m.icons) {
      const r = await request.get(icon.src);
      expect(r.ok(), icon.src).toBeTruthy();
      expect(r.headers()["content-type"]).toContain("image/png");
    }
  });

  test("service worker activates, controls the page, and serves the shell offline", async ({ page, context, browserName }) => {
    test.skip(browserName !== "chromium", "service worker + offline check is Chromium-only");
    await page.goto("/");
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    expect(new URL(scope).pathname).toBe("/");
    // First load isn't controlled until clients.claim(); reload to be sure.
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

    await context.setOffline(true);
    try {
      await page.reload();
      await expect(page.locator("#root")).toBeAttached();
      expect(await page.title()).toBe("Cove");
    } finally {
      await context.setOffline(false);
    }
  });

  // Only meaningful on a production build (`vite preview`), where JS/CSS are hashed /assets/* files.
  test("production build: hashed assets are cached and load offline", async ({ page, context, browserName }) => {
    test.skip(browserName !== "chromium", "Chromium-only");
    test.skip(!process.env.COVE_PWA_PROD, "set COVE_PWA_PROD=1 and point COVE_URL at `vite preview`");
    await page.goto("/");
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

    const scripts = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLScriptElement>("script[src]")].map((s) => new URL(s.src).pathname));
    expect(scripts.some((p) => p.startsWith("/assets/"))).toBe(true);
    await expect.poll(() => page.evaluate(async () => {
      const urls: string[] = [];
      for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) urls.push(new URL(r.url).pathname);
      return urls.filter((p) => p.startsWith("/assets/")).length;
    })).toBeGreaterThan(0);

    await context.setOffline(true);
    try {
      await page.reload();
      // The React app must actually boot from cached assets, not just the HTML shell.
      await expect(page.locator("#root > *").first()).toBeAttached({ timeout: 10_000 });
    } finally {
      await context.setOffline(false);
    }
  });

  // The app requests every page's script once it is idle, and the worker caches what passes through it: a page never opened online still opens offline.
  test("production build: a first visit, with no reload, ends with every script and stylesheet cached", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Chromium-only");
    test.skip(!process.env.COVE_PWA_PROD, "set COVE_PWA_PROD=1 and point COVE_URL at `vite preview`");
    const dist = process.env.COVE_DIST ?? path.resolve("artifacts/cove/dist/public/assets");
    const built = fs.existsSync(dist) ? fs.readdirSync(dist).filter((f) => /\.(js|css)$/.test(f)) : [];
    expect(built.length, "no production build in " + dist).toBeGreaterThan(1);

    // A fresh context: the worker is installed by this very visit. The page's own script and styles load before it takes over.
    await page.goto("/");
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await expect.poll(() => page.evaluate(async (files) => {
      const cached = new Set<string>();
      for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) cached.add(new URL(r.url).pathname.replace("/assets/", ""));
      return files.filter((f) => !cached.has(f));
    }, built), { timeout: 20_000, message: "built files still not cached after a first visit" }).toEqual([]);
  });

  test("production build: every script and stylesheet is cached, and a page's script loads from the cache offline", async ({ page, context, browserName }) => {
    test.skip(browserName !== "chromium", "Chromium-only");
    test.skip(!process.env.COVE_PWA_PROD, "set COVE_PWA_PROD=1 and point COVE_URL at `vite preview`");
    const dist = process.env.COVE_DIST ?? path.resolve("artifacts/cove/dist/public/assets");
    const built = fs.existsSync(dist) ? fs.readdirSync(dist).filter((f) => /\.(js|css)$/.test(f)) : [];
    expect(built.length, "no production build in " + dist).toBeGreaterThan(1);

    await page.goto("/");
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

    const missing = () => page.evaluate(async (files) => {
      const cached = new Set<string>();
      for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) cached.add(new URL(r.url).pathname.replace("/assets/", ""));
      return files.filter((f) => !cached.has(f));
    }, built);
    await expect.poll(missing, { timeout: 20_000, message: "built files the worker has not cached" }).toEqual([]);

    await context.setOffline(true);
    try {
      // A fresh page has not run the app, so the Settings script is not in memory: it can only come from the worker's cache.
      const offline = await context.newPage();
      await offline.goto("/");
      await expect(offline.locator("#root > *").first()).toBeAttached({ timeout: 10_000 });
      const settings = built.find((f) => f.startsWith("settings-"));
      expect(settings, "the build has a Settings chunk").toBeTruthy();
      await expect(offline.evaluate((f) => import(/* @vite-ignore */ "/assets/" + f).then(() => "loaded"), settings!)).resolves.toBe("loaded");
      await offline.close();
    } finally {
      await context.setOffline(false);
    }
  });

  // A tab opened before a deploy asks for a page script the new build no longer serves. It reloads once onto the new build instead of breaking.
  test.describe("a page script that is gone", () => {
    test.use({ serviceWorkers: "block" });

    test("production build: the tab reloads once and shows the page", async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "Chromium-only");
      test.skip(!process.env.COVE_PWA_PROD, "set COVE_PWA_PROD=1 and point COVE_URL at `vite preview`");
      // The idle prefetch must not be the first to ask for the script, so it never runs; the first request for it then fails, as after a deploy.
      await page.addInitScript(() => { (window as unknown as { requestIdleCallback: () => number }).requestIdleCallback = () => 0; });
      let asked = 0;
      await page.route("**/assets/settings-*.js", (route) => (asked++ === 0 ? route.abort() : route.continue()));
      await page.goto("/home");
      await expect(page.getByTestId("link-nav-home")).toBeVisible();
      await page.evaluate(() => history.pushState(null, "", "/settings"));
      await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible({ timeout: 15_000 });
      expect(asked, "the script was asked for again after the reload").toBeGreaterThan(1);
    });

    // A failed page stays failed in React, so "Try again" has to reload the tab. A reload was just tried here, so none is made on its own.
    test("production build: Try again loads the page once its script is back", async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "Chromium-only");
      test.skip(!process.env.COVE_PWA_PROD, "set COVE_PWA_PROD=1 and point COVE_URL at `vite preview`");
      await page.addInitScript(() => {
        (window as unknown as { requestIdleCallback: () => number }).requestIdleCallback = () => 0;
        sessionStorage.setItem("cove:chunk-reload", String(Date.now())); // the key lib/chunk-recovery.ts remembers its last reload under
      });
      let scriptBack = false;
      await page.route("**/assets/settings-*.js", (route) => (scriptBack ? route.continue() : route.abort()));
      await page.goto("/home");
      await expect(page.getByTestId("link-nav-home")).toBeVisible();
      await page.evaluate(() => history.pushState(null, "", "/settings"));
      const tryAgain = page.getByRole("button", { name: "Try again" });
      await expect(tryAgain).toBeVisible();
      scriptBack = true;
      await tryAgain.click();
      await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    });
  });

  // Opening a page whose script was already fetched (the idle prefetch) must not flash the loading state: React would keep it up for ~300 ms.
  test("production build: a prefetched page opens without the loading state", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Chromium-only");
    test.skip(!process.env.COVE_PWA_PROD, "set COVE_PWA_PROD=1 and point COVE_URL at `vite preview`");
    await page.goto("/home");
    await expect(page.getByTestId("link-nav-home")).toBeVisible();
    const fetched = () => page.evaluate(() => performance.getEntriesByType("resource").some((r) => /\/assets\/settings-[^/]*\.js/.test(r.name) && (r as PerformanceResourceTiming).responseEnd > 0));
    await expect.poll(fetched, { timeout: 20_000, message: "the idle prefetch fetched the Settings script" }).toBe(true);
    // The script has arrived; wait for it to have run (importing a loaded module resolves when it has), then a couple of frames for the app to remember it.
    const settingsUrl = await page.evaluate(() => performance.getEntriesByType("resource").map((r) => r.name).find((n) => /\/assets\/settings-[^/]*\.js/.test(n))!);
    await page.evaluate((u) => import(/* @vite-ignore */ u).then(() => 0), settingsUrl);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(0)))));
    await page.evaluate(() => {
      const w = window as unknown as { __fallbacks: number };
      w.__fallbacks = 0;
      new MutationObserver((records) => {
        for (const rec of records) for (const n of rec.addedNodes) {
          if (n instanceof Element && (n.matches('[data-testid="page-fallback"]') || n.querySelector('[data-testid="page-fallback"]'))) w.__fallbacks++;
        }
      }).observe(document.body, { childList: true, subtree: true });
      history.pushState(null, "", "/settings");
    });
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __fallbacks: number }).__fallbacks), "the loading state showed").toBe(0);
  });

  test("production build: the worker's cache is named after the build, and a new worker clears the old build's", async ({ page, request, browserName }) => {
    test.skip(browserName !== "chromium", "service worker update check is Chromium-only");
    test.skip(!process.env.COVE_PWA_PROD, "set COVE_PWA_PROD=1 and point COVE_URL at `vite preview`");
    // public/sw.js says "cove-v3"; the build adds a suffix that changes with the bundles, so a deploy does not keep the last one's files.
    const name = /const VERSION = "(cove-v3-[0-9a-f]{8})";/.exec(await (await request.get("/sw.js")).text())?.[1];
    expect(name, "the built sw.js was not stamped").toBeTruthy();

    await page.goto("/");
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    try {
      // What an earlier deploy left behind.
      await page.evaluate(async () => { await (await caches.open("cove-v3-00000000")).put("/assets/index-00000000.js", new Response("old build")); });
      expect(await page.evaluate(() => caches.keys())).toContain("cove-v3-00000000");

      await page.evaluate(async () => { await navigator.serviceWorker.register("/sw.js?e2e-prune", { scope: "/" }); });
      const toast = page.locator("[data-sonner-toast]", { hasText: "New version available" });
      await expect(toast).toBeVisible({ timeout: 15_000 });
      await Promise.all([page.waitForEvent("load"), toast.getByRole("button", { name: "Reload" }).click()]);
      await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? "")).toContain("e2e-prune");

      await expect.poll(() => page.evaluate(() => caches.keys()), { message: "the old build's cache is still there" }).toEqual([name]);
    } finally {
      await page.evaluate(async () => {
        for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
        for (const k of await caches.keys()) await caches.delete(k);
      });
    }
  });

  test("a new service worker shows an update prompt and reloads onto it", async ({ page, context, browserName }) => {
    test.skip(browserName !== "chromium", "service worker update check is Chromium-only");
    await page.goto("/");
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    // First install must not prompt.
    await expect(page.getByText("New version available")).toHaveCount(0);

    // Simulate a deploy: a new script URL at the same scope is a new worker version for the browser.
    // (Playwright can't intercept the browser's own SW update fetch, so routing sw.js isn't an option.)
    try {
      await page.evaluate(async () => { await navigator.serviceWorker.register("/sw.js?e2e-update", { scope: "/" }); });
      const toast = page.locator("[data-sonner-toast]", { hasText: "New version available" });
      await expect(toast).toBeVisible({ timeout: 15_000 });

      await Promise.all([page.waitForEvent("load"), toast.getByRole("button", { name: "Reload" }).click()]);
      await expect
        .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? ""))
        .toContain("e2e-update");
    } finally {
      // Leave no stale worker behind for later tests.
      await page.evaluate(async () => {
        for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
        for (const k of await caches.keys()) await caches.delete(k);
      });
    }
  });

  test("API requests bypass the service worker cache", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    const cached = await page.evaluate(async () => {
      const keys = await caches.keys();
      const urls: string[] = [];
      for (const k of keys) for (const r of await (await caches.open(k)).keys()) urls.push(new URL(r.url).pathname);
      return urls;
    });
    expect(cached.some((p) => p.startsWith("/api/"))).toBe(false);
  });
});

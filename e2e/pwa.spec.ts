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
  test("production build: every script and stylesheet is cached, so a page never opened online opens offline", async ({ page, context, browserName }) => {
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
      // The page chunk comes from the worker's cache, not the network.
      const settings = built.find((f) => f.startsWith("settings-"));
      expect(settings, "the build has a Settings chunk").toBeTruthy();
      await expect(page.evaluate((f) => import(/* @vite-ignore */ "/assets/" + f).then(() => "loaded"), settings!)).resolves.toBe("loaded");
      await page.goto("/settings");
      await expect(page.locator("#root > *").first()).toBeAttached({ timeout: 10_000 });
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

import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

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
  test("production build: a first visit, with no reload, ends with every script and stylesheet cached, and the page boots offline", async ({ page, context, browserName }) => {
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

    // The files were stored by the idle prefetch (a plain fetch), the page asks for them with an Origin header, and the host varies its answers by Origin (see vite.config.ts preview).
    await context.setOffline(true);
    try {
      await page.reload();
      await expect(page.locator("#root > *").first()).toBeAttached({ timeout: 10_000 });
    } finally {
      await context.setOffline(false);
    }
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

  // Read-only offline: the page keeps a copy of what the signed-in user last loaded (IndexedDB "cove-offline", "snapshot"), restores it
  // when the network is gone, and deletes it on sign-out or when the server says the session is over.
  test.describe("offline, read-only", () => {
    const title = "Offline probe link";

    /** The saved copy as text ("" when there is none). Does not create the database if the app has not. */
    const savedCopy = (page: Page) =>
      page.evaluate(async () => {
        if (!(await indexedDB.databases()).some((d) => d.name === "cove-offline")) return "";
        return new Promise<string>((resolve) => {
          const open = indexedDB.open("cove-offline");
          open.onerror = () => resolve("");
          open.onsuccess = () => {
            const db = open.result;
            if (!db.objectStoreNames.contains("snapshot")) { db.close(); return resolve(""); }
            const req = db.transaction("snapshot").objectStore("snapshot").get("current");
            req.onsuccess = () => { db.close(); resolve(req.result ? JSON.stringify(req.result) : ""); };
            req.onerror = () => { db.close(); resolve(""); };
          };
        });
      }).catch(() => "?"); // the page navigated while reading

    /** One link to read, the worker in control with every built file cached, and the saved copy written. */
    // `linkTitle`: the shared dev store keeps every test's links, so a test that looks for its own link in what was saved needs a title of its own.
    async function warm(page: Page, linkTitle = title) {
      test.skip(!process.env.COVE_PWA_PROD, "set COVE_PWA_PROD=1 and point COVE_URL at `vite preview`");
      const dist = process.env.COVE_DIST ?? path.resolve("artifacts/cove/dist/public/assets");
      const built = fs.existsSync(dist) ? fs.readdirSync(dist).filter((f) => /\.(js|css)$/.test(f)) : [];
      expect(built.length, "no production build in " + dist).toBeGreaterThan(1);
      const group = await (await page.request.post("/api/groups", { data: { name: "Offline probe group" } })).json();
      await page.request.post("/api/dials", { data: { url: "https://offline-probe.example.test/", title: linkTitle, groupId: group.id } });
      await page.goto("/library");
      await page.evaluate(async () => { await navigator.serviceWorker.ready; });
      await page.reload();
      await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
      await expect(page.getByText(linkTitle).first()).toBeVisible();
      const missing = () => page.evaluate(async (files) => {
        const cached = new Set<string>();
        for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) cached.add(new URL(r.url).pathname.replace("/assets/", ""));
        return files.filter((f) => !cached.has(f));
      }, built);
      await expect.poll(missing, { timeout: 20_000, message: "built files the worker has not cached" }).toEqual([]);
      await expect.poll(() => savedCopy(page), { timeout: 10_000, message: "the saved copy" }).toContain(linkTitle);
      return { group };
    }

    test("production build: offline, the app opens on what was last loaded; a change is refused and nothing is queued", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Chromium-only");
      await warm(page);
      await context.setOffline(true);
      const offline = await context.newPage();
      await offline.goto("/library");
      await expect(offline.getByText(title).first()).toBeVisible({ timeout: 15_000 });
      await expect(offline.getByTestId("offline-banner")).toBeVisible();
      expect(new URL(offline.url()).pathname, "stayed on the library, not the sign-in page").toBe("/library");

      // A name of its own for this run, so a link left by an earlier run cannot fail (or fool) the check below.
      const written = "offline-write-" + Date.now() + ".example.test";
      await offline.goto("/home");
      await offline.getByTestId("button-add-dial").click();
      await offline.getByTestId("input-dial-url").fill(written);
      await offline.getByTestId("button-save-dial").click();
      // The refusal itself (a toast), not the banner, which is already on screen and says "offline" too.
      await expect(offline.getByText("You're offline. Changes can't be saved until you're back online.", { exact: true })).toBeVisible();

      await context.setOffline(false);
      await expect(offline.getByTestId("offline-banner")).toBeHidden({ timeout: 15_000 });
      await offline.waitForTimeout(1500);
      // By the link's own domain (an equality filter), so a long list cannot push it out of view.
      const sent = await (await page.request.get("/api/dials?domain=" + encodeURIComponent(written))).json();
      expect(sent.total, "a change made offline was queued and sent later").toBe(0);
    });

    test("production build: online but the server cannot be reached: the same, and it recovers by itself", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Chromium-only");
      await warm(page);
      const flaky = await context.newPage();
      await flaky.route("**/api/**", (route) => route.abort());
      await flaky.goto("/library");
      await expect(flaky.getByText(title).first()).toBeVisible({ timeout: 15_000 });
      await expect(flaky.getByTestId("offline-banner")).toBeVisible();
      await flaky.unroute("**/api/**");
      await expect(flaky.getByTestId("offline-banner")).toBeHidden({ timeout: 20_000 });
      await expect(flaky.getByText(title).first()).toBeVisible();
    });

    test("production build: a browser that wrongly says it is offline still reaches the server, and the app comes back by itself", async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "Chromium-only");
      await warm(page);
      // The flag is read when the page starts; the network itself works.
      await page.addInitScript(() => Object.defineProperty(navigator, "onLine", { get: () => false }));
      await page.goto("/home");
      await expect(page.getByTestId("offline-banner")).toBeVisible();
      await expect(page.getByTestId("offline-banner")).toBeHidden({ timeout: 20_000 }); // the first check is 5 s after start
      await expect(page.getByTestId("button-add-dial")).toBeVisible();
    });

    test("production build: when the server says the session is over, the saved copy is deleted", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Chromium-only");
      await warm(page);
      const expired = await context.newPage();
      await expired.route("**/api/me", (route) => route.fulfill({ status: 401, json: { error: "Not signed in" } }));
      await expired.goto("/library");
      await expect.poll(() => savedCopy(expired), { timeout: 15_000, message: "the saved copy after a 401" }).toBe("");
      await expired.waitForTimeout(3000); // a save that was already waiting must not bring it back
      expect(await savedCopy(expired), "the saved copy three seconds after the 401").toBe("");
    });

    test("production build: locking a group deletes what was saved about its links, and they are not saved again", async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "Chromium-only");
      const own = "Lock probe link " + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
      const { group } = await warm(page, own);
      await page.goto("/home");
      await page.getByTestId(`tab-group-${group.id}`).click(); // its links are on screen (an active query) when it is locked
      await expect(page.getByText(own).first()).toBeVisible();
      await page.getByTestId(`tab-group-${group.id}`).click({ button: "right" });
      await page.getByRole("menuitem", { name: "Lock with password" }).click();
      await page.getByTestId("input-new-password").fill("probe-password");
      await page.getByTestId("button-set-password").click();
      await expect(page.getByText("Group locked with a password")).toBeVisible();
      // Which saved queries still hold the locked group's link (their keys), so a failure says where it is.
      const holding = async () => {
        const copy = await savedCopy(page);
        return copy ? (JSON.parse(copy).state.queries as { queryKey: unknown[]; state: { data: unknown } }[]).filter((q) => JSON.stringify(q.state.data).includes(own)).map((q) => JSON.stringify(q.queryKey)) : [];
      };
      await expect.poll(holding, { timeout: 10_000, message: "saved queries holding the link after locking" }).toEqual([]);
      await expect.poll(() => savedCopy(page), { timeout: 10_000, message: "saving starts again after the lock (an empty copy would pass the check above)" }).not.toBe("");
      await page.waitForTimeout(3000); // the saves that follow (they wait 1 s) must not bring the links back
      expect(await savedCopy(page), "a copy still exists three seconds later").not.toBe("");
      expect(await holding(), "saved queries holding the link three seconds later").toEqual([]);
    });

    test("production build: signing out deletes the saved copy", async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "Chromium-only");
      await warm(page);
      await page.getByRole("button", { name: /dev@localhost/ }).click();
      await page.getByTestId("menu-signout").click();
      await expect.poll(() => savedCopy(page), { timeout: 15_000, message: "the saved copy after sign-out" }).toBe("");
    });
  });
});

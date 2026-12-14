import { expect, test } from "@playwright/test";

// Unauthenticated smoke checks: SPA fallback, health, static assets, PWA files.
const ROUTES = [
  "/", "/home", "/inbox", "/library", "/collections", "/rediscover", "/health",
  "/assistant", "/import", "/restore", "/settings", "/vault", "/search", "/recover",
  "/does-not-exist",
];

test.describe("Catalyst smoke", () => {
  for (const route of ROUTES) {
    test(`deep link ${route} returns the SPA shell`, async ({ request }) => {
      const res = await request.get(route);
      expect(res.status(), route).toBe(200);
      expect(res.headers()["content-type"]).toContain("text/html");
      expect(await res.text()).toContain('<div id="root"');
    });
  }

  test("health endpoint is up", async ({ request }) => {
    const res = await request.get("/api/healthz");
    expect(res.status()).toBe(200);
  });

  test("protected API refuses anonymous callers", async ({ request }) => {
    const res = await request.get("/api/dials");
    expect([401, 403]).toContain(res.status());
  });

  test("hashed assets and PWA files load", async ({ request }) => {
    const html = await (await request.get("/")).text();
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    expect(assets.length).toBeGreaterThan(0);
    for (const a of assets) {
      const r = await request.get(a);
      expect(r.status(), a).toBe(200);
    }
    for (const f of ["/manifest.webmanifest", "/sw.js", "/__catalyst/sdk/init.js"]) {
      expect((await request.get(f)).status(), f).toBe(200);
    }
  });

  test("sign-in page renders without console errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const failed: string[] = [];
    page.on("response", (r) => {
      if (r.status() >= 500) failed.push(`${r.status()} ${r.url()}`);
    });
    await page.goto("/home");
    await page.waitForLoadState("networkidle");
    expect(failed).toEqual([]);
    expect(errors.filter((e) => !/127\.0\.0\.1:4761|ERR_CONNECTION_REFUSED|401/.test(e))).toEqual([]);
  });
});

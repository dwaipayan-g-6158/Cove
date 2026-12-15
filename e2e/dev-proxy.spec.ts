import { expect, test } from "@playwright/test";

// The web server proxies /api to the API server. The API refuses a state-changing request whose Origin host differs
// from the Host it receives (sameOrigin in middlewares/auth.ts), so the proxy has to pass the browser's Host through.
// If it rewrites Host, every write the UI makes (saving a setting, adding a link) answers 403 in the dev stack and in CI.
test("a browser write through the proxy is accepted", async ({ page }) => {
  await page.goto("/");
  const status = await page.evaluate(async () => {
    const current = await (await fetch("/api/settings")).json();
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ themeId: current.themeId }),
    });
    return res.status;
  });
  expect(status).toBe(200);
});

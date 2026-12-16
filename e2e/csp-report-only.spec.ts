import { test, expect } from "@playwright/test";

// Walks the app and fails on any Content-Security-Policy violation the browser reports. The policy is sent by the API server
// (app.ts), not by the Vite dev server, so run this against the production build served by the API server:
//   COVE_URL=http://localhost:8090 pnpm exec playwright test e2e/csp-report-only.spec.ts --project=chromium
// Against a signed-in deployment, add COVE_STORAGE_STATE=<a saved sign-in file>. Violations are read from the console (every frame).

const PAGES = ["/home", "/inbox", "/library", "/collections", "/rediscover", "/health", "/assistant", "/restore", "/import", "/settings", "/spotlight", "/vault", "/vault/bookmarks", "/vault/audit"];

if (process.env.COVE_STORAGE_STATE) test.use({ storageState: process.env.COVE_STORAGE_STATE });

test.setTimeout(120_000);

test.beforeEach(async ({ page, request }) => {
  const res = await request.get("/home");
  test.skip(!res.headers()["content-security-policy-report-only"], "this server does not send the policy (the Vite dev server does not)");
  await page.addLocatorHandler(page.getByTestId("dialog-onboarding"), async () => {
    await page.getByTestId("button-onboarding-skip").click();
  });
});

test("no page or dialog breaks the Content-Security-Policy", async ({ page, baseURL }) => {
  const seen = new Set<string>();
  page.on("console", (m) => {
    if (/Content[ -]Security[ -]Policy/i.test(m.text())) seen.add(m.text().slice(0, 300));
  });
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(baseURL ?? "");
  const made: { group?: string; dial?: string } = {};
  try {
    if (local) {
      // Something to draw: a group with a link, so tiles, favicons and the details drawer are on screen.
      made.group = (await (await page.request.post("/api/groups", { data: { name: "CSP walk" } })).json()).id;
      made.dial = (await (await page.request.post("/api/dials", { data: { url: "https://example.com/csp-walk", groupId: made.group } })).json()).id;
    }
    for (const p of PAGES) {
      await page.goto(p);
      await page.waitForLoadState("networkidle").catch(() => undefined);
      await page.waitForTimeout(800);
    }
    if (made.dial) {
      await page.goto("/home");
      await page.getByTestId(`tab-group-${made.group}`).click();
      await page.getByTestId(`tile-dial-${made.dial}`).click({ button: "right" });
      await page.getByRole("menuitem", { name: /Edit details/ }).click();
      await expect(page.getByTestId("text-dial-title")).toBeVisible();
      await page.waitForTimeout(800);
    }
  } finally {
    if (made.dial) await page.request.delete(`/api/dials/${made.dial}`);
    if (made.group) await page.request.delete(`/api/groups/${made.group}`);
  }
  expect([...seen], "the browser would have blocked these").toEqual([]);
});

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("the sign-in page and its frame do not break the Content-Security-Policy", async ({ page }) => {
    const seen = new Set<string>();
    page.on("console", (m) => {
      if (/Content[ -]Security[ -]Policy/i.test(m.text())) seen.add(m.text().slice(0, 300));
    });
    await page.goto("/sign-in");
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(6_000); // the Catalyst Web SDK loads its frame after the page
    expect([...seen], "the browser would have blocked these").toEqual([]);
  });
});

import { test, expect, type Page } from "@playwright/test";

// A failed action must say so. These three had an onSuccess and no onError, so a server error looked like nothing happened.
// Each request is answered with a 500 by the browser's own router, so the server and the data are never touched.

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(baseURL ?? ""), "creates groups, links and tokens: local in-memory server only");
  await page.addLocatorHandler(page.getByTestId("dialog-onboarding"), async () => {
    await page.getByTestId("button-onboarding-skip").click();
  });
});

const fail = (message: string) => ({ status: 500, json: { error: message } });

/**
 * Make Settings show a connected Claude key, so its Remove button exists. On a fresh store the page saves twice at load (the onboarding
 * dialog's Skip, and the device's timezone) and each save's answer replaces what was mocked here, so the mocked read says both are done.
 */
async function withConnectedKey(page: Page) {
  const timezone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({ response: res, json: { ...body, onboarded: true, timezone, ai: { ...body.ai, hasChatKey: true, keyHint: "abcd", chatProvider: "anthropic" } } });
  });
}

test("removing the AI key says so when the server refuses", async ({ page }) => {
  await withConnectedKey(page);
  await page.route("**/api/settings/ai-key", (route) => (route.request().method() === "DELETE" ? route.fulfill(fail("The key store is down")) : route.fallback()));
  await page.goto("/settings");
  await page.getByTestId("button-remove-ai").click();
  await expect(page.getByText("The key store is down"), "no toast after a failed key removal").toBeVisible();
  await expect(page.getByText("Key removed")).toHaveCount(0);
});

test("revoking a token says so when the server refuses", async ({ page }) => {
  const created = await page.request.post("/api/tokens", { data: { name: "e2e silent failure" } });
  expect(created.ok()).toBeTruthy();
  const { token } = await created.json();
  try {
    await page.route("**/api/tokens/*", (route) => (route.request().method() === "DELETE" ? route.fulfill(fail("Tokens are locked")) : route.fallback()));
    await page.goto("/settings");
    await page.getByTestId(`button-revoke-token-${token.id}`).click();
    await page.getByTestId("button-confirm").click();
    await expect(page.getByText("Tokens are locked"), "no toast after a failed revoke").toBeVisible();
    await expect(page.getByText("Token revoked")).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/tokens/${token.id}`);
  }
});

test("removing a link from a collection says so when the server refuses", async ({ page }) => {
  const group = await (await page.request.post("/api/groups", { data: { name: "Silent failures" } })).json();
  const dial = await (await page.request.post("/api/dials", { data: { url: "https://example.com/silent-failure", groupId: group.id } })).json();
  const collection = await (await page.request.post("/api/collections", { data: { name: "Silent failures" } })).json();
  try {
    expect((await page.request.post(`/api/collections/${collection.id}/items`, { data: { dialIds: [dial.id] } })).ok()).toBeTruthy();
    await page.route("**/api/collections/*/items/remove", (route) => route.fulfill(fail("The collection is read-only")));
    await page.goto(`/collections/${collection.id}`);
    // The remove button only fades in on hover, but it counts as visible. A forced click would not wait for the card to finish sliding in and could miss.
    await page.getByTestId(`button-remove-${dial.id}`).click();
    await expect(page.getByText("The collection is read-only"), "no toast after a failed remove").toBeVisible();
    await expect(page.getByText("Removed from collection")).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/collections/${collection.id}`);
    await page.request.delete(`/api/dials/${dial.id}`);
    await page.request.delete(`/api/groups/${group.id}`);
  }
});

import { test, expect } from "@playwright/test";

// A collection that does not exist is "not found", and retrying cannot fix that. A server error is still worth a retry.

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(baseURL ?? ""), "creates a collection: local in-memory server only");
  await page.addLocatorHandler(page.getByTestId("dialog-onboarding"), async () => {
    await page.getByTestId("button-onboarding-skip").click();
  });
});

test("an unknown collection says it was not found, without a Try again button", async ({ page }) => {
  await page.goto("/collections/999999999");
  await expect(page.getByRole("heading", { name: "Collection not found" })).toBeVisible();
  await expect(page.getByTestId("button-retry"), "a 404 cannot be fixed by retrying").toHaveCount(0);
  await expect(page.getByTestId("button-back-collections")).toBeVisible();
});

test("a server error on a real collection still offers Try again", async ({ page }) => {
  const collection = await (await page.request.post("/api/collections", { data: { name: "Not found spec" } })).json();
  try {
    await page.route(`**/api/collections/${collection.id}`, (route) =>
      route.request().method() === "GET" ? route.fulfill({ status: 500, json: { error: "The tide went out" } }) : route.fallback());
    await page.goto(`/collections/${collection.id}`);
    await expect(page.getByTestId("button-retry")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Collection not found" })).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/collections/${collection.id}`);
  }
});

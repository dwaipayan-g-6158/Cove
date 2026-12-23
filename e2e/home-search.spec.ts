import { test, expect } from "@playwright/test";

// Home's search box finds links in every group, not only the open one.

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(baseURL ?? ""), "creates groups and links: local in-memory server only");
  await page.addLocatorHandler(page.getByTestId("dialog-onboarding"), async () => {
    await page.getByTestId("button-onboarding-skip").click();
  });
});

test("Home search finds a link saved in another group", async ({ page }) => {
  const open = await (await page.request.post("/api/groups", { data: { name: "Search open" } })).json();
  const other = await (await page.request.post("/api/groups", { data: { name: "Search other" } })).json();
  const dial = await (await page.request.post("/api/dials", { data: { url: "https://example.com/zebrafinch", title: "Zebrafinch notes", groupId: other.id } })).json();
  try {
    await page.goto("/");
    await page.getByTestId(`tab-group-${open.id}`).click();
    for (const how of ["click", "slash"]) {
      if (how === "click") await page.getByTestId("button-home-search").click();
      else await page.keyboard.press("/");
      await expect(page.getByTestId("spotlight-panel"), how).toBeVisible();
      await page.keyboard.type("zebrafinch");
      await expect(page.getByTestId(`spotlight-result-${dial.id}`), how).toBeVisible();
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("spotlight-panel"), how).toBeHidden();
      await expect(page.getByRole("dialog"), "search window closed").toHaveCount(0);
    }
  } finally {
    await page.request.delete(`/api/dials/${dial.id}`);
    await page.request.delete(`/api/groups/${open.id}`);
    await page.request.delete(`/api/groups/${other.id}`);
  }
});

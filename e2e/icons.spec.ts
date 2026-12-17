import { test, expect } from "@playwright/test";

// Icons are bundled (the "cove-icons" plugin in vite.config.ts), so they draw with the remote Iconify API unreachable, as when offline.
test("icons draw without the Iconify API", async ({ page }) => {
  const asked: string[] = [];
  await page.route(/^https:\/\/api\.(iconify\.design|simplesvg\.com|unisvg\.com)\//, (route) => {
    // The onboarding's import step draws two browser logos from another set (simple-icons); only Lucide, which the app proper uses, is bundled.
    if (route.request().url().includes("/lucide.")) asked.push(route.request().url());
    return route.abort();
  });
  await page.addLocatorHandler(page.getByTestId("dialog-onboarding"), async () => { await page.getByTestId("button-onboarding-skip").click(); });
  for (const path of ["/home", "/library", "/collections", "/settings"]) {
    await page.goto(path);
    for (const id of ["link-nav-home", "link-nav-inbox", "link-nav-library", "link-nav-collections"]) {
      await expect(page.getByTestId(id).locator("svg").first(), path + ": the " + id + " icon").toBeVisible();
    }
  }
  expect(asked, "icons that still came from the remote API").toEqual([]);
});

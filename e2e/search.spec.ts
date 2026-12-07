import { test, expect, type Page } from "@playwright/test";

// Read-only checks: the dev database is a real library, so these tests never
// pin, hide or clear anything.

async function openSpotlight(page: Page) {
  await page.goto("/");
  const input = page.getByTestId("input-spotlight");
  // The shell attaches its Ctrl+K listener only after the app has loaded, so a single early
  // key press can be lost. Keep pressing until Spotlight is open.
  await expect(async () => {
    if (!(await input.isVisible())) await page.keyboard.press("Control+k");
    await expect(input).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  return input;
}

test("Spotlight shows widen suggestions when nothing matches", async ({ page }) => {
  const input = await openSpotlight(page);
  await input.fill('"zzqx nothing matches this phrase"');
  await expect(page.getByTestId("spotlight-widen")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Widen this search:")).toBeVisible();
});

test("Spotlight results expose pin and hide in the actions menu", async ({ page }) => {
  const res = await page.request.get("http://localhost:8080/api/dials?limit=1");
  const first = (await res.json())?.items?.[0];
  test.skip(!first, "library is empty");
  const input = await openSpotlight(page);
  await input.fill(String(first.title).split(/\s+/).slice(0, 2).join(" "));
  await expect(page.locator('[data-testid^="spotlight-result-"]').first()).toBeVisible({ timeout: 10_000 });
  // Select the first link (commands may be listed above it), then open its actions.
  for (let i = 0; i < 8; i++) {
    if (await page.locator('[data-testid^="spotlight-result-"][aria-selected="true"]').count()) break;
    await input.press("ArrowDown");
  }
  await input.press("Control+.");
  await expect(page.getByTestId("spotlight-actions")).toBeVisible();
  await expect(page.locator('[data-testid^="button-search-pin-"]').first()).toBeVisible();
  await expect(page.locator('[data-testid^="button-search-hide-"]').first()).toBeVisible();
  // Esc closes the menu, not Spotlight.
  await input.press("Escape");
  await expect(page.getByTestId("spotlight-actions")).toBeHidden();
  await expect(input).toBeVisible();
});

test("Spotlight shows suggestions when the search is empty", async ({ page }) => {
  await openSpotlight(page);
  await expect(page.getByTestId("spotlight-try-site:github.com")).toBeVisible();
});

test("Spotlight completes filters with Tab", async ({ page }) => {
  const input = await openSpotlight(page);
  await input.fill("year:20");
  await expect(page.locator('[data-testid^="spotlight-suggest-year:"]').first()).toBeVisible({ timeout: 10_000 });
  await input.press("Tab");
  await expect(input).toHaveValue(/^year:20\d\d $/);
});

test("Spotlight command mode lists commands only", async ({ page }) => {
  const input = await openSpotlight(page);
  await input.fill(">");
  await expect(page.getByTestId("spotlight-command-mode-dark").or(page.getByTestId("spotlight-command-mode-light")).first()).toBeVisible();
  await expect(page.locator('[data-testid^="spotlight-result-"]')).toHaveCount(0);
});

test("Esc clears the search before closing Spotlight", async ({ page }) => {
  const input = await openSpotlight(page);
  await input.fill("anything");
  await input.press("Escape");
  await expect(input).toHaveValue("");
  await expect(input).toBeVisible();
  await input.press("Escape");
  await expect(input).toBeHidden();
});

test("Settings shows the Search section", async ({ page }) => {
  await page.goto("/settings");
  const tab = page.getByRole("button", { name: /^search$/i }).or(page.getByRole("link", { name: /^search$/i }));
  if (await tab.first().isVisible().catch(() => false)) await tab.first().click();
  await expect(page.getByText("Meaning-based search")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/links indexed/)).toBeVisible();
  await expect(page.getByText("Hidden sites")).toBeVisible();
});

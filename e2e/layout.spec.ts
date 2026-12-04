import { test, expect, type Page } from "@playwright/test";

// Every tab's page title (h1) must start at the same left edge and top as Home,
// and no page may scroll sideways. Runs on desktop and mobile/PWA projects.
const TABS = ["/inbox", "/library", "/collections", "/rediscover", "/health", "/import", "/restore", "/settings"];

// A fresh database (as in CI) shows the first-run onboarding dialog, which blocks clicks.
// Skip it whenever it appears.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByTestId("dialog-onboarding"), async () => {
    await page.getByTestId("button-onboarding-skip").click();
  });
});

async function h1Box(page: Page, path: string) {
  await page.goto(path);
  const h1 = page.locator("main h1:visible").first();
  await expect(h1).toBeVisible({ timeout: 15_000 });
  // Wait for the page fade-in to finish (fully opaque, no transform) before measuring.
  await page.waitForFunction(() => {
    const d = document.querySelector("main > div");
    if (!d) return false;
    const cs = getComputedStyle(d);
    return cs.opacity === "1" && (cs.transform === "none" || cs.transform === "matrix(1, 0, 0, 1, 0, 0)");
  });
  const box = await h1.boundingBox();
  const fontSize = await h1.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  return { x: box!.x, y: box!.y, fontSize, overflow };
}

test("Health and Assistant render on client-side navigation (no blank page)", async ({ page, isMobile }) => {
  await page.goto("/");
  for (const name of ["health", "assistant", "health", "assistant"]) {
    if (isMobile) await page.getByTestId("button-bottom-more").click();
    await page.locator(`[data-testid="link-nav-${name}"]:visible`).first().click();
    await expect(page).toHaveURL(new RegExp(`/${name}$`));
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.querySelector("main > div")!).opacity), { timeout: 3_000 })
      .toBe("1");
  }
});

test("page titles line up across tabs", async ({ page }) => {
  const home = await h1Box(page, "/");
  expect(home.overflow).toBeLessThanOrEqual(0);
  for (const path of TABS) {
    const b = await h1Box(page, path);
    expect.soft(Math.abs(b.x - home.x), `${path} left edge`).toBeLessThanOrEqual(1);
    expect.soft(Math.abs(b.y - home.y), `${path} top`).toBeLessThanOrEqual(1);
    expect.soft(b.fontSize, `${path} title size`).toBe(home.fontSize);
    expect.soft(b.overflow, `${path} horizontal overflow`).toBeLessThanOrEqual(0);
  }
});

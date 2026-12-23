import { test, expect, type Page } from "@playwright/test";

// Every tab's page title (h1) must start at the same left edge and top as Home,
// and no page may scroll sideways. Runs on desktop and mobile/PWA projects.
// Playwright's headless Chromium hides scrollbars by default, which hides the whole class of shifts caused by
// a scrollbar appearing or disappearing. Give the browser real ones, as users have.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });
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
  // Right after load, the page can briefly measure exactly one scrollbar width (15px) too wide while the
  // vertical scrollbar appears. Give layout up to 2s to settle; real overflow stays and still fails.
  const measure = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await expect.poll(measure, { timeout: 2_000 }).toBeLessThanOrEqual(0).catch(() => {});
  const overflow = await measure();
  return { x: box!.x, y: box!.y, fontSize, overflow };
}

test("Health and Assistant render on client-side navigation (no blank page)", async ({ page, isMobile }) => {
  await page.goto("/");
  for (const name of ["health", "assistant", "health", "assistant"]) {
    const link = page.locator(`[data-testid="link-nav-${name}"]:visible`).first();
    if (isMobile) {
      // The More sheet can miss a tap made while the previous page is still fading in. Retry until it opens.
      await expect(async () => {
        if (!(await link.isVisible())) await page.getByTestId("button-bottom-more").click();
        await expect(link).toBeVisible({ timeout: 1_000 });
      }).toPass({ timeout: 10_000 });
    }
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/${name}$`));
    // The sheet closes with a slide-out animation; its links stay "visible" until it's gone.
    if (isMobile) await expect(page.getByRole("dialog")).toHaveCount(0);
    // The page's script has arrived: the loading state is gone, so what the opacity check reads below is the page.
    await expect(page.getByTestId("page-fallback"), "the page never finished loading").toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.querySelector("main > div")!).opacity), { timeout: 3_000 })
      .toBe("1");
  }
});

test("page titles line up across tabs", async ({ page }) => {
  // Nine full page loads against the dev server; 30s is too tight when other workers share it.
  test.setTimeout(90_000);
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

// ---------------------------------------------------------------------------------------------
// Wide screens. At the default 1280px Home's centring never applies, so the checks above could not
// see the shifts people report: a page-wide scrollbar that appears or disappears re-centres content,
// and Home centred itself while every other page stayed at the left edge.
// ---------------------------------------------------------------------------------------------
test.describe("wide desktop", () => {
  test.skip(({ isMobile }) => isMobile, "desktop layout only");

  const SIZES = [
    { width: 1600, height: 900 },
    { width: 1920, height: 1080 },
  ];

  for (const size of SIZES) {
    test(`page titles line up across tabs at ${size.width}px`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize(size);
      const home = await h1Box(page, "/");
      for (const path of TABS) {
        const b = await h1Box(page, path);
        expect.soft(Math.abs(b.x - home.x), `${path} left edge`).toBeLessThanOrEqual(1);
        expect.soft(b.overflow, `${path} horizontal overflow`).toBeLessThanOrEqual(0);
      }
    });
  }

  test("Home's title stays level with the other pages when a long name makes its header controls wrap", async ({ page }) => {
    // At 1280px a long first name leaves the controls too little room, so they wrap onto two rows; with the
    // header aligned to its bottom edge that used to push the title down ~17px.
    await page.route("**/api/me", async (route) => route.fulfill({ json: { ...(await (await route.fetch()).json()), name: "Bartholomew Smith" } }));
    await page.setViewportSize({ width: 1280, height: 800 });
    const home = await h1Box(page, "/");
    const settings = await h1Box(page, "/settings");
    expect(Math.abs(home.y - settings.y), "Home title top vs Settings title top").toBeLessThanOrEqual(1);
  });

  test("a page scrollbar appearing or disappearing moves nothing", async ({ page }) => {
    test.setTimeout(120_000);
    for (const width of [1600, 1920]) {
      // Taller than any page, so there is no scrollbar until the spacer is added.
      await page.setViewportSize({ width, height: 4000 });
      for (const path of ["/", "/inbox", "/library", "/settings"]) {
        const probe = async () => {
          const title = await page.locator("main h1:visible").first().boundingBox();
          const densityGroup = page.getByRole("radiogroup", { name: "Density" });
          const density = (await densityGroup.count()) > 0 ? await densityGroup.boundingBox() : null;
          return { title: title!.x, density: density?.x ?? null };
        };
        await h1Box(page, path);
        const before = await probe();
        await page.evaluate(() => {
          const s = document.createElement("div");
          s.id = "e2e-spacer";
          s.style.cssText = "position:absolute;top:0;left:0;width:1px;height:9000px;pointer-events:none";
          document.body.appendChild(s);
        });
        const withBar = await probe();
        await page.evaluate(() => document.getElementById("e2e-spacer")?.remove());
        const after = await probe();
        const where = `${path} at ${width}px`;
        expect.soft(Math.abs(withBar.title - before.title), `${where}: title moved when a scrollbar appeared`).toBeLessThanOrEqual(0.5);
        expect.soft(Math.abs(after.title - before.title), `${where}: title moved when the scrollbar went away`).toBeLessThanOrEqual(0.5);
        if (before.density !== null) {
          expect.soft(Math.abs(withBar.density! - before.density), `${where}: density control moved when a scrollbar appeared`).toBeLessThanOrEqual(0.5);
        }
      }
    }
  });

  test("Select and Done leave the filter and density controls where they are", async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await h1Box(page, "/");
    const select = page.getByTestId("button-select-mode");
    const filter = page.getByTestId("button-home-search");
    const density = page.getByRole("radiogroup", { name: "Density" });
    const xs = async () => ({ filter: (await filter.boundingBox())!.x, density: (await density.boundingBox())!.x, select: (await select.boundingBox())!.width });
    const before = await xs();
    await select.click();
    await expect(select).toHaveText(/Done/);
    const selecting = await xs();
    await select.click();
    await expect(select).toHaveText(/Select/);
    expect(Math.abs(selecting.filter - before.filter), "filter moved when Select became Done").toBeLessThanOrEqual(0.5);
    expect(Math.abs(selecting.density - before.density), "density control moved when Select became Done").toBeLessThanOrEqual(0.5);
  });

  test("Settings segmented controls keep their size when the selection changes", async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await h1Box(page, "/settings");
    for (const [testid, options] of [["seg-density", ["comfortable", "compact", "list"]], ["seg-tile", ["sm", "md", "lg"]], ["seg-sort", ["manual", "alpha", "most_visited"]]] as const) {
      const group = page.getByTestId(`${testid}-${options[0]}`).locator("..");
      await group.scrollIntoViewIfNeeded();
      const widths: number[] = [];
      for (const o of options) {
        await page.getByTestId(`${testid}-${o}`).click();
        await expect(page.getByTestId(`${testid}-${o}`)).toHaveClass(/bg-card/);
        widths.push((await group.boundingBox())!.width);
      }
      expect(Math.max(...widths) - Math.min(...widths), `${testid} width changed with the selection: ${widths.join(", ")}`).toBeLessThanOrEqual(0.5);
    }
  });
});

test("the sidebar credits its makers, with a heart that beats unless motion is reduced", async ({ page, isMobile }) => {
  test.skip(isMobile, "the sidebar is a desktop layout");
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/home");
  const credit = page.getByTestId("text-made-with-love");
  await expect(credit).toBeVisible();
  await expect(credit).toHaveText(/Made with\s*love\s*by Zoho & Dwai/);
  const heart = page.getByTestId("icon-heart");
  await expect(heart, "the heart is decoration; the word 'love' is what a screen reader hears").toHaveAttribute("aria-hidden", "true");
  const animation = () => heart.evaluate((el) => getComputedStyle(el).animationName);
  expect(await animation()).toBe("heartbeat");
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await animation()).toBe("none");
});

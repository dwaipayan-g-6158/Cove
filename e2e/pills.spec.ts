import { test, expect, type Page } from "@playwright/test";

// The sliding highlight behind the selected group tab (Home) and the current page (sidebar) must read as one
// smooth motion: it is the only fill (no second highlight fading in beside it), it never bounces past its
// target, it never paints over the label of a tab it crosses, and it does not animate for people who ask the
// system for reduced motion.

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(baseURL ?? ""), "creates groups: local in-memory server only");
  await page.addLocatorHandler(page.getByTestId("dialog-onboarding"), async () => {
    await page.getByTestId("button-onboarding-skip").click();
  });
});

type Frame = { t: number; x: number | null; y: number | null; covered: string[]; fills: string[] };

/** Records every animation frame for ~1s around an action: the indicator's position, which of the given labels it
 *  paints over (the topmost element at a label's centre is the indicator), and every tab's background colour. */
async function recordSlide(page: Page, action: () => Promise<void>, indicatorId: string, labelIds: string[], tabSelector: string) {
  await page.evaluate(({ indicatorId, labelIds, tabSelector }) => {
    const w = window as unknown as { __pill: { frames: unknown[]; done: boolean } };
    w.__pill = { frames: [], done: false };
    const t0 = performance.now();
    const tick = () => {
      const ind = document.querySelector(`[data-testid="${indicatorId}"]`);
      const r = ind?.getBoundingClientRect();
      const covered = labelIds.filter((id) => {
        const el = document.querySelector(`[data-testid="${id}"]`);
        if (!el) return false;
        const b = el.getBoundingClientRect();
        const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        return !!top?.closest(`[data-testid="${indicatorId}"]`);
      });
      const fills = [...document.querySelectorAll(tabSelector)].map((b) => getComputedStyle(b).backgroundColor);
      w.__pill.frames.push({ t: performance.now() - t0, x: r ? r.x : null, y: r ? r.y : null, covered, fills });
      if (performance.now() - t0 < 1000) requestAnimationFrame(tick);
      else w.__pill.done = true;
    };
    requestAnimationFrame(tick);
  }, { indicatorId, labelIds, tabSelector });
  await action();
  await page.waitForFunction(() => (window as unknown as { __pill: { done: boolean } }).__pill.done);
  return page.evaluate(() => (window as unknown as { __pill: { frames: unknown[] } }).__pill.frames) as Promise<Frame[]>;
}

const TRANSPARENT = "rgba(0, 0, 0, 0)";

test.describe("group tabs on Home", () => {
  const ids: number[] = [];

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    for (const name of ["Pill A", "Pill B", "Pill C"]) {
      const res = await page.request.post("/api/groups", { data: { name } });
      expect(res.ok(), `create group ${name}`).toBeTruthy();
      ids.push((await res.json()).id);
    }
    await page.goto("/");
    await expect(page.getByTestId(`tab-group-${ids[0]}`)).toBeVisible();
    await page.getByTestId(`tab-group-${ids[0]}`).click();
    await expect(page.getByTestId(`tab-group-${ids[0]}`)).toHaveAttribute("aria-selected", "true");
    await page.waitForTimeout(600); // let the first slide finish
  });

  test.afterEach(async ({ page }) => {
    for (const id of ids.splice(0)) await page.request.delete(`/api/groups/${id}`);
  });

  test("the highlight slides to the new tab without a second fill, a bounce, or covering a crossed label", async ({ page }) => {
    const [a, b, c] = ids;
    const frames = await recordSlide(page, () => page.getByTestId(`tab-group-${c}`).click(), "pill-indicator-group", [`text-tab-label-${a}`, `text-tab-label-${b}`, `text-tab-label-${c}`], '[role="tab"]');
    const xs = frames.map((f) => f.x).filter((x): x is number => x !== null);
    const final = xs[xs.length - 1]!;
    const travelled = xs.filter((x) => x > xs[0]! + 1 && x < final - 1).length;
    expect(travelled, "the highlight should visibly slide over several frames").toBeGreaterThan(3);
    expect.soft(Math.max(...xs) - final, "the highlight overshot its target").toBeLessThanOrEqual(0.5);
    const covered = new Set(frames.flatMap((f) => f.covered));
    expect.soft([...covered], "the sliding highlight painted over a tab label").toEqual([]);
    const filled = frames.flatMap((f) => f.fills).filter((f) => f !== TRANSPARENT);
    expect.soft(filled, "a tab got its own fill, so two highlights ran at once").toEqual([]);
  });

  test("with reduced motion the highlight jumps instead of sliding", async ({ page }) => {
    // The preference is read when the page loads, so set it and reload.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
    const c = ids[2]!;
    await expect(page.getByTestId(`tab-group-${c}`)).toBeVisible();
    await page.getByTestId(`tab-group-${ids[0]}`).click();
    await expect(page.getByTestId(`tab-group-${ids[0]}`)).toHaveAttribute("aria-selected", "true");
    await page.waitForTimeout(300);
    const frames = await recordSlide(page, () => page.getByTestId(`tab-group-${c}`).click(), "pill-indicator-group", [], '[role="tab"]');
    const xs = frames.map((f) => f.x).filter((x): x is number => x !== null);
    const start = xs[0]!;
    const final = xs[xs.length - 1]!;
    expect(Math.abs(final - start), "the highlight should have moved").toBeGreaterThan(20);
    const between = xs.filter((x) => Math.abs(x - start) > 1 && Math.abs(x - final) > 1);
    expect(between, "the highlight animated through intermediate positions").toEqual([]);
  });
});

test.describe("sidebar", () => {
  test.skip(({ isMobile }) => isMobile, "the sidebar is a desktop layout");

  test("the current-page highlight never paints over the label of an item it passes", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    await page.goto("/home");
    await expect(page.getByTestId("link-nav-home")).toBeVisible();
    await page.waitForTimeout(600);
    // Home to Library passes Inbox.
    const frames = await recordSlide(page, () => page.getByTestId("link-nav-library").click(), "pill-indicator-nav", ["text-nav-label-inbox", "text-nav-label-library"], '[data-testid^="link-nav-"]');
    const ys = frames.map((f) => f.y).filter((y): y is number => y !== null);
    const final = ys[ys.length - 1]!;
    expect.soft(Math.max(...ys) - final, "the highlight overshot its target").toBeLessThanOrEqual(0.5);
    const covered = new Set(frames.flatMap((f) => f.covered));
    expect.soft([...covered], "the sliding highlight painted over a nav label").toEqual([]);
  });
});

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

type Frame = { t: number; x: number | null; y: number | null; tx: number | null; ty: number | null; covered: string[]; fills: string[] };

/** How far the highlight is from its target, frame by frame, along one axis. It is measured against the target label's own position, so
 *  a strip that reorders, wraps or shifts while the test runs (other workers share this user's groups) cannot change what "start", "end"
 *  or "between" mean: the highlight can start to the right of its target, or on another row, and the numbers still hold. */
function slideOf(frames: Frame[], axis: "x" | "y") {
  const d = frames.flatMap((f) => {
    const at = axis === "x" ? f.x : f.y;
    const target = axis === "x" ? f.tx : f.ty;
    return at === null || target === null ? [] : [at - target];
  });
  const start = d[0]!;
  const end = d[d.length - 1]!;
  const dir = Math.sign(end - start) || 1; // positive: the distance to the target grows towards the end value
  return {
    start,
    end,
    /** frames strictly between the start and the end position */
    between: d.filter((v) => (v - start) * dir > 1 && (end - v) * dir > 1),
    /** how far past the end position the highlight got, in px, in the direction it travelled */
    overshoot: Math.max(...d.map((v) => (v - end) * dir)),
  };
}

/** Records every animation frame for ~1s around an action: the indicator's position, which of the given labels it
 *  paints over (the topmost element at a label's centre is the indicator), and every tab's background colour. */
async function recordSlide(page: Page, action: () => Promise<void>, indicatorId: string, labelIds: string[], tabSelector: string, targetId: string) {
  await page.evaluate(({ indicatorId, labelIds, tabSelector, targetId }) => {
    const w = window as unknown as { __pill: { frames: unknown[]; done: boolean } };
    w.__pill = { frames: [], done: false };
    const t0 = performance.now();
    const tick = () => {
      const ind = document.querySelector(`[data-testid="${indicatorId}"]`);
      const r = ind?.getBoundingClientRect();
      const tr = document.querySelector(`[data-testid="${targetId}"]`)?.getBoundingClientRect();
      const covered = labelIds.filter((id) => {
        const el = document.querySelector(`[data-testid="${id}"]`);
        if (!el) return false;
        const b = el.getBoundingClientRect();
        const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        return !!top?.closest(`[data-testid="${indicatorId}"]`);
      });
      const fills = [...document.querySelectorAll(tabSelector)].map((b) => getComputedStyle(b).backgroundColor);
      w.__pill.frames.push({ t: performance.now() - t0, x: r ? r.x : null, y: r ? r.y : null, tx: tr ? tr.x : null, ty: tr ? tr.y : null, covered, fills });
      if (performance.now() - t0 < 1000) requestAnimationFrame(tick);
      else w.__pill.done = true;
    };
    requestAnimationFrame(tick);
  }, { indicatorId, labelIds, tabSelector, targetId });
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
    const frames = await recordSlide(page, () => page.getByTestId(`tab-group-${c}`).click(), "pill-indicator-group", [`text-tab-label-${a}`, `text-tab-label-${b}`, `text-tab-label-${c}`], '[role="tab"]', `text-tab-label-${c}`);
    const slide = slideOf(frames, "x");
    expect(slide.between.length, "the highlight should visibly slide over several frames").toBeGreaterThan(3);
    expect.soft(slide.overshoot, "the highlight overshot its target").toBeLessThanOrEqual(0.5);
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
    const frames = await recordSlide(page, () => page.getByTestId(`tab-group-${c}`).click(), "pill-indicator-group", [], '[role="tab"]', `text-tab-label-${c}`);
    const slide = slideOf(frames, "x");
    expect(Math.abs(slide.end - slide.start), "the highlight should have moved").toBeGreaterThan(20);
    expect(slide.between, "the highlight animated through intermediate positions").toEqual([]);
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
    const frames = await recordSlide(page, () => page.getByTestId("link-nav-library").click(), "pill-indicator-nav", ["text-nav-label-inbox", "text-nav-label-library"], '[data-testid^="link-nav-"]', "text-nav-label-library");
    expect.soft(slideOf(frames, "y").overshoot, "the highlight overshot its target").toBeLessThanOrEqual(0.5);
    const covered = new Set(frames.flatMap((f) => f.covered));
    expect.soft([...covered], "the sliding highlight painted over a nav label").toEqual([]);
  });
});

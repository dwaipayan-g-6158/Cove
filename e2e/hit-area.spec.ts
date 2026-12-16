import { test, expect, type Page } from "@playwright/test";

// Checkboxes (16 px) and switches (36 x 20 px) are small to tap. The visible size stays; the clickable area grows to at least 40 px each way.
const REACH = 19; // from the centre: 40 px wide means a point 19 px out still lands on the control

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(baseURL ?? ""), "creates groups and links: local in-memory server only");
  await page.addLocatorHandler(page.getByTestId("dialog-onboarding"), async () => {
    await page.getByTestId("button-onboarding-skip").click();
  });
});

/** The control's drawn size, and whether a click 19 px left/right/above/below of its centre would land on it. */
async function reach(page: Page, testId: string) {
  await page.getByTestId(testId).scrollIntoViewIfNeeded();
  return page.evaluate(({ testId, reach }) => {
    const el = document.querySelector(`[data-testid="${testId}"]`)!;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const lands = (x: number, y: number) => document.elementFromPoint(x, y)?.closest("[data-testid]")?.getAttribute("data-testid") === testId;
    return {
      size: [Math.round(r.width), Math.round(r.height)],
      left: lands(cx - reach, cy), right: lands(cx + reach, cy), above: lands(cx, cy - reach), below: lands(cx, cy + reach),
    };
  }, { testId, reach: REACH });
}

test("a library checkbox can be hit from 19 px around its centre, and still draws 16 px", async ({ page }) => {
  const group = await (await page.request.post("/api/groups", { data: { name: "Hit area" } })).json();
  const dial = await (await page.request.post("/api/dials", { data: { url: "https://example.com/hit-area", groupId: group.id } })).json();
  try {
    await page.addInitScript(() => localStorage.setItem("cove.libraryView", "table"));
    await page.goto("/library");
    const r = await reach(page, `check-dial-${dial.id}`);
    expect(r.size, "visible size must not change").toEqual([16, 16]);
    expect({ left: r.left, right: r.right, above: r.above, below: r.below }, "tap area is too small").toEqual({ left: true, right: true, above: true, below: true });
    // And a tap just outside the drawn box really does toggle it.
    const box = (await page.getByTestId(`check-dial-${dial.id}`).boundingBox())!;
    await page.mouse.click(box.x - 7, box.y + box.height / 2);
    await expect(page.getByTestId(`check-dial-${dial.id}`)).toBeChecked();
  } finally {
    await page.request.delete(`/api/dials/${dial.id}`);
    await page.request.delete(`/api/groups/${group.id}`);
  }
});

test("the bigger tap area does not make the Add links list scroll", async ({ page }) => {
  // The tap area overhangs a 36 px row by a few px; in a scrolling list that overhang used to count as content below the last row.
  const group = await (await page.request.post("/api/groups", { data: { name: "Hit area add links" } })).json();
  const dial = await (await page.request.post("/api/dials", { data: { url: "https://example.com/zz-hit-area-add-links", groupId: group.id } })).json();
  const collection = await (await page.request.post("/api/collections", { data: { name: "Hit area add links" } })).json();
  try {
    await page.goto(`/collections/${collection.id}`);
    await page.getByTestId("button-add-to-collection").click();
    await page.getByTestId("input-add-links-search").fill("zz-hit-area-add-links");
    await expect(page.getByTestId(`check-add-${dial.id}`)).toBeVisible();
    // The list re-renders while the search settles, so read it until it holds still (-1: the row is not there at this instant).
    await expect.poll(() => page.evaluate((id) => {
      let el = document.querySelector(`[data-testid="check-add-${id}"]`)?.parentElement ?? null;
      while (el && getComputedStyle(el).overflowY !== "auto") el = el.parentElement;
      return el ? el.scrollHeight - el.clientHeight : -1;
    }, dial.id), { message: "the list gained a scrollbar" }).toBe(0);
  } finally {
    await page.request.delete(`/api/collections/${collection.id}`);
    await page.request.delete(`/api/dials/${dial.id}`);
    await page.request.delete(`/api/groups/${group.id}`);
  }
});

test("a switch can be hit from 19 px around its centre, and still draws 36 x 20", async ({ page }) => {
  const group = await (await page.request.post("/api/groups", { data: { name: "Hit area switch" } })).json();
  try {
    await page.goto("/settings");
    const id = `switch-device-group-${group.id}`;
    const r = await reach(page, id);
    expect(r.size, "visible size must not change").toEqual([36, 20]);
    expect({ left: r.left, right: r.right, above: r.above, below: r.below }, "tap area is too small").toEqual({ left: true, right: true, above: true, below: true });
  } finally {
    await page.request.delete(`/api/groups/${group.id}`);
  }
});

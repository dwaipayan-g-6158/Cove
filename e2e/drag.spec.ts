import { test, expect, type Page } from "@playwright/test";

// Rearranging tiles on Home: a preview follows the pointer, the other tiles make room, nothing flies back after the drop.

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(baseURL ?? ""), "creates groups and links: local in-memory server only");
  await page.addLocatorHandler(page.getByTestId("dialog-onboarding"), async () => {
    await page.getByTestId("button-onboarding-skip").click();
  });
});

async function withTiles(page: Page, run: (ids: string[], groupId: string) => Promise<void>, sortMode = "manual") {
  // Settings are shared by every spec on this server, so the view this spec needs is set on the way to the page only.
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() !== "GET") return route.fulfill({ json: {} });
    const current = await (await route.fetch()).json();
    await route.fulfill({ json: { ...current, density: "comfortable", sortMode } });
  });
  const group = await (await page.request.post("/api/groups", { data: { name: "Drag" } })).json();
  const ids: string[] = [];
  try {
    for (const n of ["one", "two", "three"]) {
      ids.push((await (await page.request.post("/api/dials", { data: { url: `https://example.com/drag-${n}`, title: n, groupId: group.id } })).json()).id);
    }
    await page.goto("/");
    await page.getByTestId(`tab-group-${group.id}`).click();
    await expect(page.getByTestId(`tile-dial-${ids[2]}`)).toBeVisible();
    await page.waitForTimeout(1_000); // entrance animation
    await run(ids, group.id);
  } finally {
    for (const id of ids) await page.request.delete(`/api/dials/${id}`);
    await page.request.delete(`/api/groups/${group.id}`);
  }
}

const box = async (page: Page, id: string) => (await page.getByTestId(`tile-dial-${id}`).boundingBox())!;

/** Picks up one tile and holds it over another, without letting go. */
async function hold(page: Page, from: string, over: string) {
  const a = await box(page, from);
  const b = await box(page, over);
  await page.mouse.move(a.x + a.width / 2, a.y + 40);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + 40, { steps: 12 });
  await page.waitForTimeout(600);
}

test("while dragging, a preview follows the pointer and the other tiles make room", async ({ page }) => {
  await withTiles(page, async (ids) => {
    const [first, second, third] = [await box(page, ids[0]), await box(page, ids[1]), await box(page, ids[2])];
    await hold(page, ids[0], ids[2]);
    await expect(page.getByTestId("drag-preview")).toBeVisible();
    const preview = (await page.getByTestId("drag-preview").boundingBox())!;
    expect(Math.abs(preview.x - third.x), "preview is under the pointer").toBeLessThan(20);
    expect(Math.abs((await box(page, ids[1])).x - first.x), "second tile moved back one place").toBeLessThan(10);
    expect(Math.abs((await box(page, ids[2])).x - second.x), "third tile moved back one place").toBeLessThan(10);
    await page.mouse.up();
  });
});

test("after the drop, tiles stay where they landed", async ({ page }) => {
  await withTiles(page, async (ids) => {
    const [first, second] = [await box(page, ids[0]), await box(page, ids[1])];
    await hold(page, ids[0], ids[2]);
    await page.mouse.up();
    // Sample every frame: a tile that is already in place must not jump back to where it was.
    const xs: number[] = await page.getByTestId(`tile-dial-${ids[1]}`).evaluate(
      (el) => new Promise<number[]>((done) => {
        const seen: number[] = [];
        const tick = () => { seen.push(el.getBoundingClientRect().x); if (seen.length < 40) requestAnimationFrame(tick); else done(seen); };
        tick();
      }),
    );
    const off = Math.max(...xs.map((x) => Math.abs(x - first.x)));
    expect(off, `second tile left its new place after the drop (old x ${second.x}): ${xs.map(Math.round).join(" ")}`).toBeLessThan(12);
    await expect(page.getByTestId("drag-preview")).toHaveCount(0);
  });
});

test("when sorting is not manual, a drop says why and offers to switch", async ({ page }) => {
  await withTiles(page, async (ids) => {
    await hold(page, ids[0], ids[2]);
    await page.mouse.up();
    await expect(page.getByText("Tiles can only be rearranged with manual sorting")).toBeVisible();
    const save = page.waitForRequest((r) => r.url().endsWith("/api/settings") && r.method() !== "GET");
    await page.getByRole("button", { name: "Switch to manual" }).click();
    expect((await save).postDataJSON()).toEqual({ sortMode: "manual" });
  }, "alpha");
});

test("a tile dropped on a group tab moves to that group", async ({ page }) => {
  const target = await (await page.request.post("/api/groups", { data: { name: "Drag target" } })).json();
  try {
    await withTiles(page, async (ids) => {
      const a = await box(page, ids[0]);
      const tab = (await page.getByTestId(`tab-group-${target.id}`).boundingBox())!;
      await page.mouse.move(a.x + a.width / 2, a.y + 40);
      await page.mouse.down();
      await page.mouse.move(tab.x + tab.width / 2, tab.y + tab.height / 2, { steps: 12 });
      await page.mouse.up();
      await expect(page.getByText("Moved to Drag target")).toBeVisible();
      await expect(page.getByTestId(`tile-dial-${ids[0]}`)).toHaveCount(0);
    });
  } finally {
    await page.request.delete(`/api/groups/${target.id}`);
  }
});

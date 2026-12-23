import { test, expect } from "@playwright/test";

// Home's search box finds links in every group, not only the open one.

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(baseURL ?? ""), "creates groups and links: local in-memory server only");
  await page.addLocatorHandler(page.getByTestId("dialog-onboarding"), async () => {
    await page.getByTestId("button-onboarding-skip").click();
  });
});

test("typing in Home's search box lists matches from every group under it", async ({ page }) => {
  const open = await (await page.request.post("/api/groups", { data: { name: "Search open" } })).json();
  const other = await (await page.request.post("/api/groups", { data: { name: "Search other" } })).json();
  const add = async (path: string, title: string) => (await (await page.request.post("/api/dials", { data: { url: `https://example.com/${path}`, title, groupId: other.id } })).json()).id as string;
  const ids = [await add("zebrafinch", "Zebrafinch notes"), await add("zebrafinch-song", "Zebrafinch songs")];
  try {
    await page.goto("/");
    await page.getByTestId(`tab-group-${open.id}`).click();
    const input = page.getByTestId("input-home-search");
    const list = page.getByRole("listbox", { name: "Matching bookmarks" });

    await page.keyboard.press("/");
    await expect(input, "/ puts the cursor in the box").toBeFocused();
    await page.keyboard.type("zebrafinch");
    await expect(list.getByRole("option")).toHaveCount(2);
    await expect(page.getByTestId("spotlight-panel"), "no separate search window").toHaveCount(0);
    await expect(input, "typing stays in the box").toBeFocused();

    // Arrow keys choose a match and Enter opens it.
    await page.keyboard.press("ArrowDown");
    const second = list.getByRole("option").nth(1);
    await expect(second).toHaveAttribute("aria-selected", "true");
    const href = (await second.textContent())!.includes("songs") ? "https://example.com/zebrafinch-song" : "https://example.com/zebrafinch";
    await page.context().route("https://example.com/**", (r) => r.fulfill({ body: "ok" }));
    const popup = page.waitForEvent("popup");
    await page.keyboard.press("Enter");
    expect((await popup).url()).toBe(href);

    await input.fill("zzzz-nothing-here");
    await expect(page.getByTestId("text-home-search-empty")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(input).toHaveValue("");
    await expect(list).toHaveCount(0);
  } finally {
    for (const id of ids) await page.request.delete(`/api/dials/${id}`);
    await page.request.delete(`/api/groups/${open.id}`);
    await page.request.delete(`/api/groups/${other.id}`);
  }
});

import { test, expect, type Page } from "@playwright/test";

// "Refresh picture" fetches the page and takes its screenshot, which can take up to ~20s. The click must be
// acknowledged at once (a loading toast), and the outcome must always show, including failure.

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(baseURL ?? ""), "creates groups and links: local in-memory server only");
  await page.addLocatorHandler(page.getByTestId("dialog-onboarding"), async () => {
    await page.getByTestId("button-onboarding-skip").click();
  });
});

let groupId = "";
let dial: Record<string, unknown> & { id: string } = { id: "" };

test.beforeEach(async ({ page }) => {
  const g = await page.request.post("/api/groups", { data: { name: "Refresh toast" } });
  expect(g.ok()).toBeTruthy();
  groupId = (await g.json()).id;
  const d = await page.request.post("/api/dials", { data: { url: "https://example.com/refresh-toast", groupId } });
  expect(d.ok()).toBeTruthy();
  dial = await d.json();
  await page.goto("/");
  await page.getByTestId(`tab-group-${groupId}`).click();
  await expect(page.getByTestId(`tile-dial-${dial.id}`)).toBeVisible();
});

test.afterEach(async ({ page }) => {
  await page.request.delete(`/api/dials/${dial.id}`);
  await page.request.delete(`/api/groups/${groupId}`);
});

/** Hold the refresh request until release() is called, then answer with the given response. */
async function holdRefresh(page: Page, answer: { status?: number; json: unknown }) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route("**/api/dials/*/refresh", async (route) => {
    await gate;
    await route.fulfill({ status: answer.status ?? 200, json: answer.json });
  });
  return release;
}

const fromTileMenu = async (page: Page) => {
  await page.getByTestId(`tile-dial-${dial.id}`).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Refresh picture" }).click();
};

const fromDrawer = async (page: Page) => {
  await page.getByTestId(`tile-dial-${dial.id}`).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Edit details/ }).click();
  await page.getByTestId("button-drawer-refresh").click();
};

for (const [where, start] of [["tile menu", fromTileMenu], ["details drawer", fromDrawer]] as const) {
  test.describe(`Refresh picture from the ${where}`, () => {
    test("shows a loading toast at once, while the request is still running", async ({ page }) => {
      const release = await holdRefresh(page, { json: { ...dial, enrichmentStatus: "done" } });
      await start(page);
      await expect(page.getByText("Refreshing picture"), "no feedback while the refresh runs").toBeVisible({ timeout: 1_000 });
      release();
      await expect(page.getByText("Picture refreshed")).toBeVisible();
      await expect(page.getByText("Refreshing picture")).toHaveCount(0);
    });

    test("says so when it fails", async ({ page }) => {
      const release = await holdRefresh(page, { status: 502, json: { error: "The site didn't answer" } });
      await start(page);
      await expect(page.getByText("Refreshing picture")).toBeVisible({ timeout: 1_000 });
      release();
      await expect(page.getByText("The site didn't answer")).toBeVisible();
      await expect(page.getByText("Refreshing picture")).toHaveCount(0);
    });

    test("says the picture will update by itself when the server is still working", async ({ page }) => {
      const release = await holdRefresh(page, { json: { ...dial, enrichmentStatus: "processing" } });
      await start(page);
      await expect(page.getByText("Refreshing picture")).toBeVisible({ timeout: 1_000 });
      release();
      await expect(page.getByText(/update on its own/)).toBeVisible();
    });
  });
}

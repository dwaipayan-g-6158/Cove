import { test, expect } from "@playwright/test";

// A Refresh that the server could not finish in time answers with the link still "processing" and keeps working. The open drawer
// must pick up the finished link on its own, without being closed and reopened.

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(baseURL ?? ""), "creates groups and links: local in-memory server only");
  await page.addLocatorHandler(page.getByTestId("dialog-onboarding"), async () => {
    await page.getByTestId("button-onboarding-skip").click();
  });
});

test("the open drawer shows the finished link after a slow refresh, then stops asking", async ({ page }) => {
  const group = await (await page.request.post("/api/groups", { data: { name: "Drawer refresh" } })).json();
  const dial = await (await page.request.post("/api/dials", { data: { url: "https://example.com/drawer-refresh", groupId: group.id } })).json();
  try {
    // "real" until Refresh is pressed; then the server says processing, and a moment later (the background work ending) done.
    let phase: "real" | "processing" | "done" = "real";
    let readsAfterDone = 0;
    await page.route(`**/api/dials/${dial.id}`, async (route) => {
      if (route.request().method() !== "GET" || phase === "real") return route.fallback();
      const current = await (await route.fetch()).json();
      if (phase === "done") readsAfterDone++;
      await route.fulfill({ json: phase === "processing" ? { ...current, enrichmentStatus: "processing" } : { ...current, title: "Finished page title", enrichmentStatus: "done" } });
    });
    await page.route(`**/api/dials/${dial.id}/refresh`, async (route) => {
      phase = "processing";
      setTimeout(() => { phase = "done"; }, 2_500);
      await route.fulfill({ json: { ...dial, enrichmentStatus: "processing" } });
    });

    await page.goto("/");
    await page.getByTestId(`tab-group-${group.id}`).click();
    await page.getByTestId(`tile-dial-${dial.id}`).click({ button: "right" });
    await page.getByRole("menuitem", { name: /Edit details/ }).click();
    await page.getByTestId("button-drawer-refresh").click();
    await expect(page.getByText(/update on its own/)).toBeVisible();

    await expect(page.getByTestId("text-dial-title"), "the drawer still shows the old link").toHaveText("Finished page title", { timeout: 15_000 });

    // Done: no more polling.
    const seen = readsAfterDone;
    await page.waitForTimeout(6_000);
    expect(readsAfterDone, "the drawer keeps asking after the link is done").toBe(seen);
  } finally {
    await page.request.delete(`/api/dials/${dial.id}`);
    await page.request.delete(`/api/groups/${group.id}`);
  }
});

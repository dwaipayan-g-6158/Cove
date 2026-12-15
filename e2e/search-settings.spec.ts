import { test, expect, type Page } from "@playwright/test";

// The Search section of Settings (meaning-based search, hidden sites) and the "Hide from search" switch in a
// link's details. These tests add and remove hidden sites, so they only run against a local in-memory server,
// never a real library (COVE_URL pointing elsewhere skips them).

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(baseURL ?? ""), "writes data: local in-memory server only");
  await page.addLocatorHandler(page.getByTestId("dialog-onboarding"), async () => {
    await page.getByTestId("button-onboarding-skip").click();
  });
});

type Status = { semanticEnabled: boolean; totalDials: number; indexedDials: number; embeddedDials: number };

async function openSearchSettings(page: Page, status?: () => Status, opts: { admin?: boolean } = {}) {
  if (status) await page.route("**/api/search/status", (route) => route.fulfill({ json: status() }));
  if (opts.admin) {
    await page.route("**/api/me", async (route) => route.fulfill({ json: { ...(await (await route.fetch()).json()), isSuperadmin: true } }));
  }
  await page.goto("/settings");
  const card = page.getByTestId("card-semantic-search");
  await card.scrollIntoViewIfNeeded();
  await expect(card).toBeVisible();
  return card;
}

test.describe("meaning-based search", () => {
  test("Off: says what it is in plain words, and keeps the server variable for admins", async ({ page }) => {
    const card = await openSearchSettings(page, () => ({ semanticEnabled: false, totalDials: 12, indexedDials: 12, embeddedDials: 0 }));
    await expect(card).toContainText(/what it.s about/i);
    await expect(page.getByTestId("pill-semantic")).toHaveText("Off");
    await expect(card).toContainText("Not set up on this server");
    await expect(card, "an env var name is no use to someone who cannot change the server").not.toContainText("EMBEDDINGS_API_KEY");
    await expect(page.getByTestId("button-reindex")).toHaveCount(0);
  });

  test("Off, as an admin: the setup details are one click away", async ({ page }) => {
    const card = await openSearchSettings(page, () => ({ semanticEnabled: false, totalDials: 12, indexedDials: 12, embeddedDials: 0 }), { admin: true });
    const details = page.getByTestId("details-semantic-admin");
    await expect(details).toContainText("For admins");
    await details.getByText("For admins").click();
    await expect(card).toContainText("EMBEDDINGS_API_KEY");
  });

  test("Indexing: shows progress, offers to index the rest, and turns On when done", async ({ page }) => {
    let embedded = 40;
    let reindexCalls = 0;
    await page.route("**/api/search/reindex", (route) => {
      reindexCalls++;
      return route.fulfill({ json: { queued: 136 } });
    });
    await openSearchSettings(page, () => ({ semanticEnabled: true, totalDials: 176, indexedDials: 176, embeddedDials: embedded }));
    await expect(page.getByTestId("pill-semantic")).toHaveText("Indexing 40 of 176");
    const bar = page.getByTestId("progress-semantic");
    await expect(bar).toHaveAttribute("aria-valuenow", "40");
    await expect(bar).toHaveAttribute("aria-valuemax", "176");
    await page.getByTestId("button-reindex").click();
    await expect(page.getByText("Indexing 136 links")).toBeVisible();
    expect(reindexCalls).toBe(1);
    embedded = 176; // the server finished; the card refreshes by itself
    await expect(page.getByTestId("pill-semantic")).toHaveText("On", { timeout: 12_000 });
    await expect(page.getByTestId("button-reindex")).toHaveCount(0);
  });

  test("On: every link is understood", async ({ page }) => {
    const card = await openSearchSettings(page, () => ({ semanticEnabled: true, totalDials: 176, indexedDials: 176, embeddedDials: 176 }));
    await expect(page.getByTestId("pill-semantic")).toHaveText("On");
    await expect(card).toContainText("All 176 links");
    await expect(page.getByTestId("button-reindex")).toHaveCount(0);
  });
});

test.describe("hidden sites in Settings", () => {
  const cleanup = async (page: Page, domain: string) => {
    await page.request.delete(`/api/search/blocked-domains/${domain}`);
  };

  test("a pasted address is added as a bare domain, and removed again", async ({ page }) => {
    await openSearchSettings(page);
    await page.getByTestId("input-hide-site").fill("https://www.Hide-Me.example.com/some/page?x=1");
    await page.getByTestId("button-hide-site").click();
    await expect(page.getByTestId("blocked-domain-hide-me.example.com")).toBeVisible();
    await expect(page.getByTestId("input-hide-site")).toHaveValue("");
    await page.getByRole("button", { name: "Show hide-me.example.com again" }).click();
    await expect(page.getByTestId("blocked-domain-hide-me.example.com")).toHaveCount(0);
    await cleanup(page, "hide-me.example.com");
  });

  test("Enter adds it too, and something that is not a domain says so", async ({ page }) => {
    await openSearchSettings(page);
    const input = page.getByTestId("input-hide-site");
    await input.fill("nope");
    await input.press("Enter");
    await expect(page.getByTestId("text-hide-site-error")).toHaveText("That doesn't look like a domain");
    await expect(page.getByTestId("blocked-domain-nope"), "an invalid entry must not become a hidden site").toHaveCount(0);
    await input.fill("enter.example.com");
    await input.press("Enter");
    await expect(page.getByTestId("blocked-domain-enter.example.com")).toBeVisible();
    await expect(page.getByTestId("text-hide-site-error")).toHaveCount(0);
    await cleanup(page, "enter.example.com");
  });
});

test.describe("Hide from search, in a link's details", () => {
  let groupId = "";
  let dialId = "";
  const create = async (page: Page, url: string) => {
    const g = await page.request.post("/api/groups", { data: { name: "Hide switch" } });
    groupId = (await g.json()).id;
    const d = await page.request.post("/api/dials", { data: { url, groupId } });
    dialId = (await d.json()).id;
    await page.goto("/");
    await page.getByTestId(`tab-group-${groupId}`).click();
    await page.getByTestId(`tile-dial-${dialId}`).click({ button: "right" });
    await page.getByRole("menuitem", { name: /Edit details/ }).click();
  };
  const blocked = async (page: Page): Promise<string[]> => (await page.request.get("/api/search/blocked-domains")).json();
  const inIndex = async (page: Page) => ((await (await page.request.get("/api/search/index")).json()).items as Array<{ id: string }>).some((i) => i.id === dialId);

  test.afterEach(async ({ page }) => {
    for (const d of ["hide-me.example.com", "example.org"]) await page.request.delete(`/api/search/blocked-domains/${d}`);
    if (dialId) await page.request.delete(`/api/dials/${dialId}`);
    if (groupId) await page.request.delete(`/api/groups/${groupId}`);
    dialId = groupId = "";
  });

  test("one click hides the link's site from search, with an Undo", async ({ page }) => {
    await create(page, "https://hide-me.example.com/page");
    const sw = page.getByTestId("switch-hide-from-search");
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("label-hide-from-search")).toHaveText("Hide hide-me.example.com from search");
    expect(await inIndex(page)).toBe(true);
    await sw.click();
    await expect(sw).toHaveAttribute("aria-checked", "true");
    expect(await blocked(page)).toContain("hide-me.example.com");
    expect(await inIndex(page), "the link must leave the search index").toBe(false);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(sw).toHaveAttribute("aria-checked", "false");
    expect(await blocked(page)).not.toContain("hide-me.example.com");
    expect(await inIndex(page)).toBe(true);
  });

  test("a hidden link is gone from Spotlight straight away, without reloading", async ({ page }) => {
    const openSpotlight = async () => {
      const input = page.getByTestId("input-spotlight");
      await expect(async () => {
        if (!(await input.isVisible())) await page.keyboard.press("Control+k");
        await expect(input).toBeVisible({ timeout: 1_000 });
      }).toPass({ timeout: 15_000 });
      return input;
    };
    const rows = page.locator('[data-testid^="spotlight-result-"]').filter({ hasText: "hide-me" });
    await create(page, "https://hide-me.example.com/page");
    await page.keyboard.press("Escape"); // close the drawer
    await expect(page.getByTestId("switch-hide-from-search")).toHaveCount(0);
    const input = await openSpotlight();
    await input.fill("hide-me");
    await expect(rows.first(), "the link should be found before it is hidden").toBeVisible({ timeout: 10_000 });
    // Escape clears the search first, then closes Spotlight.
    await expect(async () => {
      if (await input.isVisible()) await input.press("Escape");
      await expect(input).toBeHidden({ timeout: 500 });
    }).toPass({ timeout: 8_000 });
    await page.getByTestId(`tile-dial-${dialId}`).click({ button: "right" });
    await page.getByRole("menuitem", { name: /Edit details/ }).click();
    await page.getByTestId("switch-hide-from-search").click();
    await expect(page.getByTestId("switch-hide-from-search")).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape"); // close the drawer
    await expect(page.getByTestId("switch-hide-from-search")).toHaveCount(0);
    const again = await openSpotlight();
    await again.fill("hide-me");
    await expect(rows, "Spotlight kept showing a link whose site was just hidden").toHaveCount(0, { timeout: 5_000 });
  });

  test("Spotlight's own \"Never show\" action removes the link straight away, without reloading", async ({ page }) => {
    const g = await page.request.post("/api/groups", { data: { name: "Hide from Spotlight" } });
    groupId = (await g.json()).id;
    const d = await page.request.post("/api/dials", { data: { url: "https://hide-me.example.com/page", groupId } });
    dialId = (await d.json()).id;
    await page.goto("/");
    const input = page.getByTestId("input-spotlight");
    await expect(async () => {
      if (!(await input.isVisible())) await page.keyboard.press("Control+k");
      await expect(input).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await input.fill("hide-me");
    const rows = page.locator('[data-testid^="spotlight-result-"]').filter({ hasText: "hide-me" });
    await expect(rows.first(), "the link should be found before it is hidden").toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Control+.");
    await page.getByTestId(`button-search-hide-${dialId}`).click();
    expect(await blocked(page)).toContain("hide-me.example.com");
    await expect(rows, "Spotlight kept showing a link whose site was just hidden from its own menu").toHaveCount(0, { timeout: 5_000 });
  });

  test("when a parent domain is hidden the switch says so, and turning it off shows the site again", async ({ page }) => {
    await page.request.post("/api/search/blocked-domains", { data: { domain: "example.org" } });
    await create(page, "https://docs.example.org/page");
    const sw = page.getByTestId("switch-hide-from-search");
    await expect(sw).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("label-hide-from-search")).toHaveText("Hidden from search because example.org is hidden");
    await sw.click();
    await expect(sw).toHaveAttribute("aria-checked", "false");
    expect(await blocked(page)).not.toContain("example.org");
  });
});

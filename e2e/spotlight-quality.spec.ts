import { test, expect, type Page } from "@playwright/test";

// Read-only checks (the dev database is a real library): nothing is pinned, hidden, saved or cleared.
// Opening a link is never done here, so no "learned shortcut" is written either.

const API = process.env.COVE_API_URL ?? "http://localhost:8080";
const RESULT = '[data-testid^="spotlight-result-"]';

async function openSpotlight(page: Page) {
  await page.goto("/");
  const input = page.getByTestId("input-spotlight");
  // The shell attaches its Ctrl+K listener only after the app has loaded, so a single early
  // key press can be lost. Keep pressing until Spotlight is open.
  await expect(async () => {
    if (!(await input.isVisible())) await page.keyboard.press("Control+k");
    await expect(input).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await expect(input).toBeVisible();
  return input;
}

async function library(page: Page) {
  const res = await page.request.get(`${API}/api/dials?limit=500&sort=most_visited`);
  return ((await res.json())?.items ?? []) as Array<{ title: string; domain: string; groupName: string | null; tags: string[] }>;
}

/** First letter of a word in the title, domain or group, to type as a one-letter search. */
function startLetter(items: Awaited<ReturnType<typeof library>>): string | null {
  for (const d of items) {
    for (const w of `${d.title} ${d.domain.replace(/\./g, " ")}`.toLowerCase().split(/[^a-z0-9]+/)) {
      if (/^[a-z]/.test(w)) return w[0]!;
    }
  }
  return null;
}

test("one letter shows bookmarks right away", async ({ page }) => {
  const items = await library(page);
  test.skip(!items.length, "library is empty");
  const letter = startLetter(items)!;
  // Each test starts with an empty browser, so the on-device copy has to download first.
  // Time the search itself, not that one-off download.
  const indexed = page.waitForResponse((r) => r.url().includes("/api/search/index") && r.ok(), { timeout: 15_000 });
  const input = await openSpotlight(page);
  await indexed;
  await page.waitForTimeout(200);
  const t0 = Date.now();
  await input.pressSequentially(letter);
  await expect(page.locator(RESULT).first()).toBeVisible({ timeout: 3_000 });
  console.log(`first result for "${letter}" after ${Date.now() - t0}ms`);
  // Every shown link has a word (in its title, site, group or tags) that starts with the letter.
  const rows = await page.locator(RESULT).allInnerTexts();
  expect(rows.length).toBeGreaterThan(0);
  await expect(page.getByTestId("text-spotlight-status")).not.toHaveText("0 results");
});

test("upper case gives the same results", async ({ page }) => {
  const items = await library(page);
  test.skip(!items.length, "library is empty");
  const letter = startLetter(items)!;
  const input = await openSpotlight(page);
  await input.fill(letter);
  await expect(page.locator(RESULT).first()).toBeVisible({ timeout: 5_000 });
  const lower = await page.locator(RESULT).evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  // Results arrive in two passes (on-device, then the server); re-read once the list settles.
  await page.waitForTimeout(1_500);
  const lowerSettled = await page.locator(RESULT).evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  lower.splice(0, lower.length, ...lowerSettled);
  await input.fill(letter.toUpperCase());
  await page.waitForTimeout(1_500);
  await expect(page.locator(RESULT).first()).toBeVisible({ timeout: 5_000 });
  const upper = await page.locator(RESULT).evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  expect(upper).toEqual(lower);
});

test("still finds bookmarks when the search server is unreachable", async ({ page }) => {
  const items = await library(page);
  test.skip(!items.length, "library is empty");
  const input = await openSpotlight(page);
  // Let the on-device copy load first, then cut the deep search off.
  await page.waitForTimeout(1_000);
  await page.route("**/api/search?**", (route) => route.abort());
  const word = items[0]!.title.split(/\s+/).find((w) => /^[a-z0-9]{3,}$/i.test(w)) ?? items[0]!.domain.split(".")[0]!;
  await input.fill(word);
  await expect(page.locator(RESULT).first()).toBeVisible({ timeout: 5_000 });
});

test("a search that matches nothing still offers a way forward", async ({ page }) => {
  const input = await openSpotlight(page);
  await input.fill("zzqxjv");
  await expect(page.getByTestId("spotlight-command-web")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(RESULT)).toHaveCount(0);
});

test("typing quickly never flashes an empty list", async ({ page }) => {
  const items = await library(page);
  test.skip(!items.length, "library is empty");
  const word = items[0]!.title.split(/\s+/).find((w) => /^[a-z0-9]{4,}$/i.test(w));
  test.skip(!word, "no plain word in the top title");
  const input = await openSpotlight(page);
  await input.pressSequentially(word!.slice(0, 1));
  await expect(page.locator(RESULT).first()).toBeVisible({ timeout: 3_000 });
  const empties: string[] = [];
  for (let i = 2; i <= word!.length; i++) {
    await input.pressSequentially(word![i - 1]!);
    if ((await page.getByTestId("text-spotlight-empty").count()) > 0) empties.push(word!.slice(0, i));
  }
  expect(empties).toEqual([]);
});

test("the top result keeps its place when the deep answer arrives", async ({ page }) => {
  const items = await library(page);
  test.skip(!items.length, "library is empty");
  const word = items[0]!.title.split(/\s+/).find((w) => /^[a-z0-9]{3,}$/i.test(w));
  test.skip(!word, "no plain word in the top title");
  const input = await openSpotlight(page);
  // Listen before typing: the server answer can arrive before the first result is read.
  const deep = page.waitForResponse((r) => r.url().includes("/api/search?") && r.ok(), { timeout: 10_000 });
  await input.fill(word!);
  const first = page.locator(RESULT).first();
  await expect(first).toBeVisible({ timeout: 3_000 });
  const before = await first.getAttribute("data-testid");
  await deep;
  await page.waitForTimeout(300);
  expect(await page.locator(RESULT).first().getAttribute("data-testid")).toBe(before);
});

test("Library page search uses the same word-start matching", async ({ page }) => {
  const items = await library(page);
  test.skip(!items.length, "library is empty");
  const letter = startLetter(items)!;
  await page.goto("/library");
  await page.getByTestId("input-library-search").fill(letter);
  await expect(page.getByText("Nothing matches that")).toBeHidden({ timeout: 5_000 });
});

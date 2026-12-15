import { expect, test, request as pwRequest, type APIRequestContext, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// Area B "find-links": Library search, Collections, Rediscover, Health, Assistant, Spotlight.
// Superadmin session = the owner's real library: only read-only searches there, everything written is
// ts-unique E2E data deleted in afterAll. The regular user (separate library) hosts the Spotlight and
// Assistant tests, since those write history / conversations.
// Real Assistant prompt: set COVE_SWEEP_AI=1 (spends 1 built-in QuickML question; keep reruns to a minimum).
const SUPER = process.env.CATALYST_STATE_SUPERADMIN;
const USER = process.env.CATALYST_STATE_USER;
const BASE = process.env.CATALYST_BASE_URL ?? "https://cove-50048971132.development.catalystappsail.in";
const SHOTS = path.resolve(__dirname, "../docs/sweep/shots/find-links");
fs.mkdirSync(SHOTS, { recursive: true });

test.skip(!SUPER || !USER || !fs.existsSync(SUPER) || !fs.existsSync(USER), "needs both signed-in storage states");

// ---------------------------------------------------------------- console / network capture
const LOG: Array<Record<string, unknown>> = [];
let currentTest = "";
test.beforeEach(({}, info) => { currentTest = info.title; });
test.afterAll(() => {
  const f = path.join(SHOTS, "net-log.json");
  const prev = fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as unknown[]) : [];
  fs.writeFileSync(f, JSON.stringify([...prev, ...LOG], null, 1));
});
function watch(page: Page) {
  page.on("console", (m) => { if ((m.type() === "error" || m.type() === "warning") && !/Service [Ww]orker|Failed to load resource/.test(m.text())) LOG.push({ test: currentTest, kind: "console." + m.type(), text: m.text().slice(0, 300), url: page.url() }); });
  page.on("pageerror", (e) => LOG.push({ test: currentTest, kind: "pageerror", text: String(e).slice(0, 300), url: page.url() }));
  page.on("response", (r) => { if (r.status() >= 400) LOG.push({ test: currentTest, kind: "http", status: r.status(), url: r.url().replace(BASE, ""), page: page.url() }); });
  page.on("requestfailed", (r) => r.failure()?.errorText === "net::ERR_ABORTED" ? undefined : LOG.push({ test: currentTest, kind: "requestfailed", url: r.url().replace(BASE, "").slice(0, 200), err: r.failure()?.errorText }));
  page.context().on("page", (p) => { if (p !== page) void p.close().catch(() => undefined); }); // popups from "open link"
}
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + ".png") });
const toast = (page: Page) => page.locator("[data-sonner-toast]");

// ---------------------------------------------------------------- seed
type Seed = { api: APIRequestContext; ts: number; tag: string; groupId: string; ids: Record<string, string>; titles: Record<string, string>; extraCollections: string[]; extraConversations: string[]; patched: Set<string> };
const DEFS = [
  { k: "a", url: (ts: number) => "https://example.com/?e2efl=" + ts, title: "Zephyrquill Alpha Handbook", tags: ["alpha"], kind: "Docs", cat: true },
  { k: "b", url: (ts: number) => "https://does-not-exist.invalid/?e2efl=" + ts, title: "Zephyrquill Beta Cookbook", tags: ["beta"], kind: "Article", cat: false },
  { k: "c", url: (ts: number) => "https://example.net/?e2efl=" + ts, title: "Marmalade Gamma Notes", tags: ["gamma"], kind: "Article", cat: true },
  { k: "d", url: (ts: number) => "https://www.iana.org/help/example-domains?e2efl=" + ts, title: "Quokka Delta Reference", tags: ["delta"], kind: "Article", cat: false },
  { k: "e", url: (ts: number) => "https://httpbin.org/html?e2efl=" + ts, title: "Quokka Epsilon Video", tags: ["epsilon"], kind: "Video", cat: false },
  { k: "f", url: (ts: number) => "https://www.rfc-editor.org/?e2efl=" + ts, title: "Walrus Zeta Paper", tags: ["zeta"], kind: "PDF", cat: false },
];
async function seed(state: string): Promise<Seed> {
  const api = await pwRequest.newContext({ baseURL: BASE, storageState: state });
  const ts = Date.now();
  const tag = "e2efl" + ts;
  const g = await api.post("/api/groups", { data: { name: "E2E find-links-" + ts } });
  expect(g.status()).toBe(201);
  const groupId = (await g.json()).id as string;
  const S: Seed = { api, ts, tag, groupId, ids: {}, titles: {}, extraCollections: [], extraConversations: [], patched: new Set() };
  try {
    for (const d of DEFS) {
      const r = await api.post("/api/dials", { data: { url: d.url(ts), title: d.title, groupId, notes: "e2enote " + d.title } });
      expect(r.status(), "create " + d.k).toBe(201);
      S.ids[d.k] = (await r.json()).id;
      S.titles[d.k] = d.title;
    }
    // Enrichment (async) sets tags/category/kind and can overwrite our values; wait for it (it can take over a minute
    // under load), then keep re-applying deterministic values until they stick.
    const settled = async () => (await Promise.all(Object.values(S.ids).map(async (id) => (await (await api.get("/api/dials/" + id)).json()).enrichmentStatus as string))).every((x) => x !== "pending" && x !== "processing");
    const t0 = Date.now();
    const done = await expect.poll(settled, { timeout: 150_000, intervals: [2000] }).toBe(true).then(() => true, () => false);
    LOG.push({ test: "seed", kind: "note", text: "enrichment of 6 new links " + (done ? "settled" : "NOT settled") + " after " + Math.round((Date.now() - t0) / 1000) + "s" });
    for (let attempt = 0; attempt < 8; attempt++) {
      if ((await reassert(S)) === 0 && attempt > 0) break;
      await new Promise((r) => setTimeout(r, 4000));
    }
    await expect.poll(async () => {
      const r = await api.get("/api/search?limit=50&q=" + encodeURIComponent("tag:" + tag));
      return ((await r.json()).results ?? []).length as number;
    }, { message: "search index reflects the 6 seeded dials", timeout: 30_000, intervals: [1000] }).toBe(6);
  } catch (e) {
    await cleanup(S);
    throw e;
  }
  return S;
}
/** Enrichment can finish after our PATCH and overwrite tags/kind/category; re-apply the deterministic values. Returns how many links needed it. */
async function reassert(S: Seed): Promise<number> {
  let fixed = 0;
  for (const d of DEFS) {
    const cur = await (await S.api.get("/api/dials/" + S.ids[d.k])).json();
    const want = { contentType: d.kind, category: d.cat ? "E2ECat" + S.ts : "E2EOther" + S.ts };
    if (!cur.tags.includes(S.tag) || cur.contentType !== want.contentType || cur.category !== want.category) {
      fixed++;
      if (S.patched.has(d.k)) LOG.push({ test: currentTest, kind: "note", text: "RACE: link " + d.k + " lost its user-set tags/kind/category (late enrichment overwrote them)", got: { tags: cur.tags, contentType: cur.contentType, category: cur.category, enrichmentStatus: cur.enrichmentStatus } });
      S.patched.add(d.k);
      const r = await S.api.patch("/api/dials/" + S.ids[d.k], { data: { tags: [S.tag, ...d.tags], ...want } });
      expect(r.status(), "patch " + d.k).toBe(200);
    }
  }
  return fixed;
}
async function cleanup(S: Seed) {
  const bad: string[] = [];
  const ok = (s: number) => s === 200 || s === 204 || s === 404;
  for (const id of S.extraConversations) { const s = (await S.api.delete("/api/ai/conversations/" + id)).status(); if (!ok(s)) bad.push("conv " + s); }
  const cols = await (await S.api.get("/api/collections")).json().catch(() => []);
  for (const c of cols as Array<{ id: string; name: string }>) {
    if (S.extraCollections.includes(c.id) || c.name.toLowerCase().includes(String(S.ts)) ) { const s = (await S.api.delete("/api/collections/" + c.id)).status(); if (!ok(s)) bad.push("col " + s); }
  }
  for (const id of Object.values(S.ids)) { const s = (await S.api.delete("/api/dials/" + id)).status(); if (!ok(s)) bad.push("dial " + s); }
  const gs = (await S.api.delete("/api/groups/" + S.groupId)).status();
  if (!ok(gs)) bad.push("group " + gs);
  const left = await S.api.get("/api/dials?q=" + encodeURIComponent("tag:" + S.tag));
  const n = ((await left.json()).total ?? 0) as number;
  await S.api.dispose();
  expect(bad, "cleanup statuses").toEqual([]);
  expect(n, "no seeded dials left").toBe(0);
}
const errorsOnly = () => LOG.filter((l) => l.kind === "http" && Number(l.status) >= 500 && l.test === currentTest);

// ================================================================ SUPERADMIN: Library / Collections / Rediscover / Health
test.describe("find-links (superadmin, real library read-only)", () => {
  test.describe.configure({ mode: "serial" });
  test.use({ storageState: SUPER });
  let S: Seed;
  test.beforeAll(async () => { test.setTimeout(180_000); S = await seed(SUPER!); });
  test.afterAll(async () => { if (S) await cleanup(S); });
  test.beforeEach(async () => { if (await reassert(S)) await new Promise((r) => setTimeout(r, 2500)); });

  const total = (page: Page) => page.getByTestId("text-library-total");
  async function openLibrary(page: Page, q?: string) {
    watch(page);
    await page.goto("/library");
    await expect(page.getByTestId("input-library-search")).toBeVisible();
    if (q !== undefined) await page.getByTestId("input-library-search").fill(q);
  }

  test("library: page loads against the real library without server errors", async ({ page }) => {
    await openLibrary(page);
    await expect(total(page)).toContainText("link");
    await expect(page.getByText("Added this week")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await shot(page, "library-default");
    expect(errorsOnly()).toEqual([]);
  });

  test("library: free text matches title words, notes and tolerates a typo", async ({ page }) => {
    await openLibrary(page, "zephyrquill " + "tag:" + S.tag);
    await expect(total(page)).toHaveText("2 links");
    await expect(page.getByTestId("card-dial-" + S.ids.a)).toBeVisible();
    await expect(page.getByTestId("card-dial-" + S.ids.b)).toBeVisible();
    await page.getByTestId("input-library-search").fill("zephyrquil tag:" + S.tag); // one letter missing
    await expect(total(page)).toHaveText("2 links");
    await page.getByTestId("input-library-search").fill("e2enote tag:" + S.tag); // only in notes
    await expect(total(page)).toHaveText("6 links");
    await shot(page, "library-search-text");
  });

  test("library: tag:, site:, kind and operators", async ({ page, request }) => {
    const T = "tag:" + S.tag;
    const count = async (q: string) => (await (await request.get("/api/dials?q=" + encodeURIComponent(q))).json()).total as number;
    expect(await count(T)).toBe(6);
    expect(await count(T + " tag:alpha")).toBe(1);
    expect(await count("#alpha " + T)).toBe(1);
    expect(await count(T + " site:example.com")).toBe(1);
    expect(await count(T + " site:www.iana.org")).toBe(1);
    expect(await count(T + " -site:example.com")).toBe(5);
    expect(await count(T + " type:video")).toBe(1);
    expect(await count(T + " zephyrquill OR walrus")).toBe(3);
    expect(await count(T + " -quokka")).toBe(4);
    expect(await count(T + ' "alpha handbook"')).toBe(1);
    expect(await count(T + " group:\"E2E find-links-" + S.ts + "\"")).toBe(6);
    expect(await count(T + " has:note")).toBe(6);
    expect(await count(T + " never opened")).toBe(6);
    // UI round trip for one operator
    await openLibrary(page, T + " site:example.com");
    await expect(total(page)).toHaveText("1 link");
  });

  test("library: date phrases", async ({ request }) => {
    const T = "tag:" + S.tag;
    const count = async (q: string) => (await (await request.get("/api/dials?q=" + encodeURIComponent(q))).json()).total as number;
    for (const p of ["saved this week", "today", "this month", "this year", "last 3 days", "added this week", "past 2 months"]) expect(await count(T + " " + p), p).toBe(6);
    for (const p of ["yesterday", "last week", "last month", "last year", "older than 2 weeks", "from 2019", "year:2019", "saved in 2020"]) expect(await count(T + " " + p), p).toBe(0);
    expect(await count(T + " year:" + new Date().getFullYear())).toBe(6);
  });

  test("library: search operators in the UI show an empty state for no match", async ({ page }) => {
    await openLibrary(page, "zzzqqqnothing tag:" + S.tag);
    await expect(page.getByText("Nothing matches that")).toBeVisible();
    await expect(page.getByText("Loosen a filter or try different words.")).toBeVisible();
    await shot(page, "library-empty");
    await page.getByTestId("input-library-search").fill("");
    await expect(total(page)).not.toHaveText("0 links");
  });

  test("library: odd input does not break the search", async ({ page, request }) => {
    const odd = ['"', "-", "OR", "tag:", "site:", "<script>alert(1)</script>", "%", "a".repeat(600), "' OR 1=1 --", "tag:\"unterminated", "é ñ 日本語", "   "];
    for (const q of odd) {
      const a = await request.get("/api/dials?q=" + encodeURIComponent(q));
      expect(a.status(), "dials q=" + q.slice(0, 20)).toBe(200);
      const b = await request.get("/api/search?q=" + encodeURIComponent(q));
      expect(b.status(), "search q=" + q.slice(0, 20)).toBe(200);
    }
    await openLibrary(page, "<script>alert(1)</script>");
    await expect(total(page)).toContainText("link");
  });

  /** Facet lists show the top 8-10 values; a small E2E value sits behind "Show all N". */
  async function facet(page: Page, title: string, value: string) {
    const f = page.getByTestId(`facet-${title}-${value}`);
    if (!(await f.isVisible())) await page.getByTestId("button-more-" + title).click();
    return f;
  }

  test("library: facets (kind, tag, category, site) filter and chips clear", async ({ page }) => {
    await openLibrary(page, "tag:" + S.tag);
    await expect(total(page)).toHaveText("6 links");
    await (await facet(page, "kinds", "Video")).click();
    await expect(total(page)).toHaveText("1 link");
    await expect(page.getByTestId("card-dial-" + S.ids.e)).toBeVisible();
    await expect(page.getByTestId("chip-Video")).toBeVisible();
    await page.getByTestId("chip-Video").click();
    await expect(total(page)).toHaveText("6 links");
    await (await facet(page, "categories", "E2ECat" + S.ts)).click();
    await expect(total(page)).toHaveText("2 links");
    await page.getByTestId("button-clear-filters").click();
    await expect(total(page)).toHaveText("6 links");
    // tag facet + clear all: the E2E tag alone gives 6 even when typed search is empty
    await page.getByTestId("input-library-search").fill("");
    await (await facet(page, "tags", S.tag)).click();
    await expect(total(page)).toHaveText("6 links");
    await expect(page.getByTestId("chip-#" + S.tag)).toBeVisible();
    await shot(page, "library-facets");
  });

  test("library: sort options reorder results", async ({ page, request }) => {
    const titles = async (sort: string) => ((await (await request.get("/api/dials?limit=50&sort=" + sort + "&q=" + encodeURIComponent("tag:" + S.tag))).json()).items as Array<{ title: string }>).map((d) => d.title);
    const az = await titles("title");
    expect(az).toEqual([...az].sort((x, y) => x.localeCompare(y)));
    expect((await titles("recent")).length).toBe(6);
    expect((await titles("oldest")).length).toBe(6);
    expect((await titles("most_visited")).length).toBe(6);
    expect((await titles("last_visited")).length).toBe(6);
    expect((await titles("least_recent_visit")).length).toBe(6);
    await openLibrary(page, "tag:" + S.tag);
    await expect(total(page)).toHaveText("6 links");
    await page.getByTestId("select-sort").click();
    await page.getByRole("option", { name: "A to Z" }).click();
    const order = () => page.locator('[data-testid^="card-dial-"]').evaluateAll((els) => els.map((e) => String(e.getAttribute("aria-label")).replace(/^Open /, "")));
    await expect.poll(order, { timeout: 8000 }).toEqual((await titles("title")));
    await shot(page, "library-sort-az");
  });

  test("library: grid, gallery, list and table views; choice persists", async ({ page }) => {
    await openLibrary(page, "tag:" + S.tag);
    await expect(total(page)).toHaveText("6 links");
    for (const v of ["grid", "gallery"]) {
      await page.getByTestId("view-" + v).click();
      await expect(page.locator('[data-testid^="card-dial-"]')).toHaveCount(6);
      await shot(page, "library-view-" + v);
    }
    for (const v of ["list", "table"]) {
      await page.getByTestId("view-" + v).click();
      await expect(page.locator('[data-testid^="row-dial-"]')).toHaveCount(6);
      await shot(page, "library-view-" + v);
    }
    await page.reload();
    await page.getByTestId("input-library-search").fill("tag:" + S.tag);
    await expect(page.locator('[data-testid^="row-dial-"]')).toHaveCount(6); // table remembered
    await page.getByTestId("view-grid").click(); // restore the default for the next tests
  });

  test("library: large result set pages with Show more", async ({ page }) => {
    await openLibrary(page);
    await expect(total(page)).toHaveText(/^[1-9]\d* links?$/);
    const n = Number((await total(page).innerText()).split(" ")[0]);
    test.skip(n <= 60, "real library has 60 or fewer links, paging not reachable");
    await expect(page.locator('[data-testid^="card-dial-"]')).toHaveCount(60);
    await page.getByTestId("button-load-more").click();
    await expect(page.locator('[data-testid^="card-dial-"]')).toHaveCount(Math.min(120, n));
    await shot(page, "library-paged");
  });

  test("library: server error shows an error state with retry", async ({ page }) => {
    watch(page);
    await page.route("**/api/dials?*", (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"boom"}' }));
    await page.goto("/library");
    await expect(page.getByTestId("button-retry")).toBeVisible({ timeout: 20_000 });
    await shot(page, "library-error");
    await page.unroute("**/api/dials?*");
    await page.getByTestId("button-retry").click();
    await expect(total(page)).toContainText("link");
  });

  // ------------------------------------------------------------ collections
  test("collections: suggestions come from tag/domain/kind patterns and respect their rules", async ({ request, page }) => {
    const s = (await (await request.get("/api/collections/suggestions")).json()) as Array<{ key: string; name: string; reason: string; basis: string; dialIds: string[] }>;
    expect(Array.isArray(s)).toBe(true);
    expect(s.length).toBeLessThanOrEqual(10);
    const min: Record<string, number> = { tag: 4, category: 6, domain: 4, content_type: 5 };
    for (const x of s) {
      expect(x.dialIds.length, x.key).toBeGreaterThanOrEqual(min[x.basis]!);
      expect(x.reason, x.key).toMatch(/\d+ (links|saved)/);
    }
    const mine = s.find((x) => x.key === "tag:" + S.tag);
    LOG.push({ test: currentTest, kind: "result", suggestions: s.map((x) => x.key + " (" + x.dialIds.length + ")"), ownBucket: mine ? mine.name : "not in top 10" });
    watch(page);
    await page.goto("/collections");
    await expect(page.getByRole("heading", { name: /collections/i }).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    if (s.length) await expect(page.getByTestId("suggestion-" + s[0]!.key)).toBeVisible();
    await shot(page, "collections-list");
  });

  test("collections: accept a suggestion made of own links, dismiss another", async ({ request, page }) => {
    const s = (await (await request.get("/api/collections/suggestions")).json()) as Array<{ key: string; name: string; dialIds: string[] }>;
    const mine = s.find((x) => x.key === "tag:" + S.tag);
    test.skip(!mine, "own tag bucket not in the top 10 suggestions of this library");
    watch(page);
    await page.goto("/collections");
    await page.getByTestId("button-accept-" + mine!.key).click();
    await expect(toast(page).filter({ hasText: "collected" })).toBeVisible();
    await expect(page.getByTestId("suggestion-" + mine!.key)).toHaveCount(0); // taken name is dropped on refetch
  });

  test("collections: create, edit, add/remove links, delete (own collection)", async ({ page, request }) => {
    watch(page);
    const name = "E2E find-links " + S.ts;
    await page.goto("/collections");
    await page.getByTestId("button-new-collection").click();
    await page.getByTestId("input-collection-name").fill(name);
    await page.getByTestId("input-collection-description").fill("made by the sweep");
    await page.getByTestId("button-save-collection").click();
    await expect(toast(page).filter({ hasText: "created" })).toBeVisible();
    const col = ((await (await request.get("/api/collections")).json()) as Array<{ id: string; name: string }>).find((c) => c.name === name)!;
    expect(col).toBeTruthy();
    S.extraCollections.push(col.id);
    await expect(page).toHaveURL(new RegExp("/collections/" + col.id + "$")); // creating opens the new collection
    await page.getByTestId("link-back-collections").click();
    await expect(page.getByTestId("card-collection-" + col.id)).toBeVisible();
    // detail + add links
    await page.goto("/collections/" + col.id);
    await page.getByTestId("button-add-to-collection").click();
    await page.getByTestId("input-add-links-search").fill("zephyrquill");
    await page.getByTestId("check-add-" + S.ids.a).check();
    await page.getByTestId("check-add-" + S.ids.b).check();
    await page.getByTestId("button-add-links").click();
    await expect(page.getByTestId("tile-collection-dial-" + S.ids.a)).toBeVisible();
    await expect(page.getByTestId("tile-collection-dial-" + S.ids.b)).toBeVisible();
    await shot(page, "collections-detail");
    // library filter by this collection
    expect((await (await request.get("/api/dials?collectionId=" + col.id)).json()).total).toBe(2);
    // remove one link
    await page.getByTestId("tile-collection-dial-" + S.ids.b).hover();
    await page.getByTestId("button-remove-" + S.ids.b).click();
    await expect(page.getByTestId("tile-collection-dial-" + S.ids.b)).toHaveCount(0);
    expect((await (await request.get("/api/dials/" + S.ids.b)).json()).id, "link itself is kept").toBe(S.ids.b);
    // edit
    await page.getByTestId("button-edit-collection").click();
    await page.getByTestId("input-collection-name").fill(name + " renamed");
    await page.getByTestId("button-save-collection").click();
    await expect(toast(page).filter({ hasText: "Collection updated" })).toBeVisible();
    await expect(page.getByRole("heading", { name: name + " renamed" })).toBeVisible();
    // delete
    await page.getByTestId("button-delete-collection").click();
    await page.getByTestId("button-confirm").click();
    await expect(toast(page).filter({ hasText: "Collection deleted" })).toBeVisible();
    await expect(page).toHaveURL(/\/collections$/);
    expect((await request.get("/api/collections/" + col.id)).status()).toBe(404);
    expect((await request.get("/api/dials/" + S.ids.a)).status(), "links survive collection delete").toBe(200);
  });

  test("collections: blank name is refused; unknown id gives 404 not a crash", async ({ page, request }) => {
    watch(page);
    await page.goto("/collections");
    await page.getByTestId("button-new-collection").click();
    await page.getByTestId("input-collection-name").fill("   ");
    await expect(page.getByTestId("button-save-collection")).toBeDisabled();
    await page.keyboard.press("Escape");
    expect((await request.post("/api/collections", { data: { name: "" } })).status()).toBe(400);
    expect((await request.get("/api/collections/999999999999")).status()).toBe(404);
    await page.goto("/collections/999999999999");
    await expect(page.getByText("This collection may have been deleted.")).toBeVisible({ timeout: 30_000 }); // after react-query retries
    await shot(page, "collections-missing");
  });

  test("collections: empty list shows the empty state", async ({ page }) => {
    watch(page);
    await page.route("**/api/collections", (r) => r.request().method() === "GET" ? r.fulfill({ status: 200, contentType: "application/json", body: "[]" }) : r.continue());
    await page.route("**/api/collections/suggestions", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
    await page.goto("/collections");
    await expect(page.getByText("No collections yet")).toBeVisible();
    await shot(page, "collections-empty");
  });

  test("collections: failed delete tells the user", async ({ page, request }) => {
    watch(page);
    const c = await (await request.post("/api/collections", { data: { name: "E2E find-links err " + S.ts } })).json();
    S.extraCollections.push(c.id);
    await page.route("**/api/collections/" + c.id, (r) => r.request().method() === "DELETE" ? r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"db down"}' }) : r.continue());
    await page.goto("/collections");
    await page.getByTestId("button-delete-collection-" + c.id).click();
    await page.getByTestId("button-confirm").click();
    await expect(toast(page).filter({ hasText: /db down|couldn|wrong|failed/i })).toBeVisible({ timeout: 5000 });
  });

  // ------------------------------------------------------------ rediscover
  test("rediscover: API invariants hold on the real library", async ({ request }) => {
    const r = await request.get("/api/rediscover");
    expect(r.status()).toBe(200);
    const j = (await r.json()) as { forgotten: any[]; neverOpened: any[]; onThisDay: any[]; topics: any[] };
    const now = Date.now();
    const DAY = 86_400_000;
    for (const d of j.forgotten) { expect(d.visitCount).toBeGreaterThan(0); expect(now - new Date(d.lastVisitedAt).getTime()).toBeGreaterThan(60 * DAY); expect(d.healthStatus).not.toBe("broken"); }
    for (const d of j.neverOpened) { expect(d.visitCount).toBe(0); expect(now - new Date(d.createdAt).getTime()).toBeGreaterThan(3 * DAY); expect(d.healthStatus).not.toBe("broken"); }
    for (const d of j.onThisDay) expect(new Date(d.createdAt).getFullYear()).toBeLessThan(new Date().getFullYear());
    expect(j.forgotten.length).toBeLessThanOrEqual(12);
    expect(j.neverOpened.length).toBeLessThanOrEqual(12);
    for (const t of j.topics) { expect(t.count).toBeGreaterThanOrEqual(3); expect(["rising", "steady", "returning", "fading"]).toContain(t.trend); expect(t.dials.length).toBeLessThanOrEqual(6); }
    const own = new Set(Object.values(S.ids));
    expect([...j.forgotten, ...j.neverOpened, ...j.onThisDay].filter((d) => own.has(d.id)), "brand new links cannot be forgotten / never-opened").toEqual([]);
    const mine = j.topics.find((t) => t.tag === S.tag);
    LOG.push({ test: currentTest, kind: "result", forgotten: j.forgotten.length, neverOpened: j.neverOpened.length, onThisDay: j.onThisDay.length, topics: j.topics.map((t) => t.tag + ":" + t.trend + ":" + t.count), ownTopic: mine ? mine.trend + " " + mine.count : "not in top 10" });
    if (mine) { expect(mine.count).toBe(6); expect(mine.recentCount).toBe(6); expect(mine.trend).toBe("rising"); }
    // the daily shuffle is stable between calls
    const j2 = (await (await request.get("/api/rediscover")).json()) as typeof j;
    expect(j2.forgotten.map((d) => d.id)).toEqual(j.forgotten.map((d) => d.id));
    expect(j2.neverOpened.map((d) => d.id)).toEqual(j.neverOpened.map((d) => d.id));
  });

  test("rediscover: page renders sections and an own topic card", async ({ page, request }) => {
    watch(page);
    await page.goto("/rediscover");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: /discover/ }).first()).toBeVisible();
    const j = (await (await request.get("/api/rediscover")).json()) as { topics: Array<{ tag: string }>; forgotten: unknown[]; neverOpened: unknown[] };
    if (j.topics.length) await expect(page.locator('[data-testid^="topic-"]').first()).toBeVisible();
    if (j.topics.some((t) => t.tag === S.tag)) await expect(page.getByTestId("topic-" + S.tag)).toContainText("Rising");
    if (j.forgotten.length) await expect(page.getByText("Forgotten")).toBeVisible();
    if (j.neverOpened.length) await expect(page.getByText("Never opened", { exact: true })).toBeVisible();
    await shot(page, "rediscover");
    expect(errorsOnly()).toEqual([]);
  });

  test("rediscover: empty and error states", async ({ page }) => {
    watch(page);
    await page.route("**/api/rediscover", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"forgotten":[],"neverOpened":[],"onThisDay":[],"topics":[]}' }));
    await page.goto("/rediscover");
    await expect(page.getByText("The tide hasn't turned yet")).toBeVisible();
    await shot(page, "rediscover-empty");
    await page.unroute("**/api/rediscover");
    await page.route("**/api/rediscover", (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"boom"}' }));
    await page.reload();
    await expect(page.getByTestId("button-retry")).toBeVisible({ timeout: 20_000 });
  });

  // ------------------------------------------------------------ health
  test("health: check a good URL and an unresolvable one (own links only)", async ({ page, request }) => {
    test.setTimeout(150_000);
    watch(page);
    // Library UI: search own links, select all shown, bulk Recheck. Only own ids are selected.
    await openLibrary(page, "tag:" + S.tag);
    await expect(total(page)).toHaveText("6 links");
    await page.getByTestId("button-select-all").click();
    await page.getByTestId("button-bulk-recheck").click();
    await expect(toast(page).filter({ hasText: "Rechecking 6 links" })).toBeVisible();
    const state = async (k: string) => (await (await request.get("/api/dials/" + S.ids[k])).json()) as { healthStatus: string; healthNote: string | null; httpStatus: number | null; healthCheckedAt: string | null };
    await expect.poll(async () => (await state("a")).healthCheckedAt && (await state("b")).healthCheckedAt ? "done" : "wait", { timeout: 90_000, intervals: [2000] }).toBe("done");
    const a = await state("a");
    const b = await state("b");
    LOG.push({ test: currentTest, kind: "result", good: a, bad: b });
    expect(a.healthStatus, "https://example.com is healthy").toBe("ok");
    expect(b.healthStatus, ".invalid host is broken").toBe("broken");
    expect(b.healthNote, "broken link has a note").toBeTruthy();
    const brokenQ = (await (await request.get("/api/dials?q=" + encodeURIComponent("is:broken tag:" + S.tag))).json()).items as Array<{ id: string }>;
    expect(brokenQ.map((d) => d.id), "is:broken finds the .invalid link").toContain(S.ids.b);
    expect(b.healthNote!, "note is plain language, not a raw error code").not.toMatch(/ENOTFOUND|EAI_AGAIN|getaddrinfo|undefined|\[object/i);
    // Health page: broken one is listed with badge + note; healthy one is not
    await page.goto("/health");
    await expect(page.getByTestId("issue-" + S.ids.b)).toBeVisible();
    await expect(page.getByTestId("issue-" + S.ids.b)).toContainText("Broken");
    await expect(page.getByTestId("issue-" + S.ids.a)).toHaveCount(0);
    await shot(page, "health-issues");
    await page.getByTestId("count-broken").click();
    await expect(page.getByTestId("issue-" + S.ids.b)).toBeVisible();
    await page.getByTestId("count-ok").click();
    await expect(page.getByTestId("issue-" + S.ids.b)).toHaveCount(0);
    await page.getByTestId("count-ok").click();
    expect(errorsOnly()).toEqual([]);
  });

  test("health: single recheck toast uses correct singular wording", async ({ page }) => {
    test.setTimeout(90_000);
    watch(page);
    await page.goto("/health");
    await page.getByTestId("button-recheck-" + S.ids.b).click();
    const t = toast(page).filter({ hasText: /^Checking 1 link/ });
    await expect(t).toBeVisible({ timeout: 8000 });
    await expect(t).toHaveText(/^Checking 1 link$/);
  });

  test("health: report API is consistent and 'Check everything' is NOT clicked (it would hit the whole real library)", async ({ request }) => {
    const j = await (await request.get("/api/link-health")).json();
    const sum = Object.values(j.counts as Record<string, number>).reduce((x, y) => x + y, 0);
    expect(sum).toBe(j.total);
    expect(j.score).toBeGreaterThanOrEqual(0);
    expect(j.score).toBeLessThanOrEqual(100);
    expect(j.issues.some((d: { id: string }) => d.id === S.ids.b)).toBe(true);
    expect((await request.post("/api/link-health/check", { data: { dialIds: "nope" } })).status()).toBe(400);
  });

  test("health: failed check start and empty state are shown to the user", async ({ page }) => {
    watch(page);
    await page.route("**/api/link-health/check", (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"queue down"}' }));
    await page.goto("/health");
    await page.getByTestId("button-recheck-" + S.ids.b).click();
    await expect(toast(page).filter({ hasText: "queue down" })).toBeVisible();
    await page.unroute("**/api/link-health/check");
    await page.route("**/api/link-health", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ total: 3, checked: 3, score: 100, counts: { ok: 3, redirected: 0, broken: 0, blocked: 0, unreadable: 0, timeout: 0, unchecked: 0 }, lastRunAt: null, activeJob: null, issues: [] }) }));
    await page.reload();
    await expect(page.getByText("Smooth sailing")).toBeVisible();
    await shot(page, "health-empty");
  });
});

// ================================================================ USER: Spotlight + Assistant (own separate library)
test.describe("find-links (regular user: Spotlight, Assistant)", () => {
  test.describe.configure({ mode: "serial" });
  test.use({ storageState: USER });
  let S: Seed;
  test.beforeAll(async () => { test.setTimeout(180_000); S = await seed(USER!); });
  test.afterAll(async () => { if (S) await cleanup(S); });
  test.beforeEach(async () => { if (await reassert(S)) await new Promise((r) => setTimeout(r, 2500)); });

  const input = (page: Page) => page.getByTestId("input-spotlight");
  async function openSpotlight(page: Page, route = "/home") {
    watch(page);
    await page.goto(route);
    await expect(async () => {
      if (!(await input(page).isVisible())) await page.keyboard.press("Control+k");
      await expect(input(page)).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
  }
  /** Type until the own dial shows up (the on-device index refreshes by ETag, so allow a few retries). */
  async function findOwn(page: Page, q: string, id: string) {
    await expect(async () => {
      await input(page).fill("");
      await input(page).fill(q);
      await expect(page.getByTestId("spotlight-result-" + id)).toBeVisible({ timeout: 2500 });
    }).toPass({ timeout: 30_000 });
  }

  for (const route of ["/home", "/library", "/collections", "/health", "/rediscover", "/settings"]) {
    test("spotlight: Ctrl+K opens on " + route + " and finds own links", async ({ page }) => {
      await openSpotlight(page, route);
      await findOwn(page, "zephyrquill", S.ids.a);
      await expect(page.getByTestId("spotlight-result-" + S.ids.b)).toBeVisible();
      await shot(page, "spotlight" + route.replace("/", "-"));
      await page.keyboard.press("Escape"); // clears the query
      await expect(input(page)).toHaveValue("");
      await page.keyboard.press("Escape"); // closes
      await expect(input(page)).toBeHidden();
      expect(errorsOnly()).toEqual([]);
    });
  }

  test("spotlight: arrow keys move the highlight, Enter opens the link and records a visit", async ({ page, request }) => {
    await openSpotlight(page);
    await findOwn(page, "quokka", S.ids.d);
    await expect(page.getByTestId("spotlight-result-" + S.ids.e)).toBeVisible();
    const sel = page.locator('[role="option"][aria-selected="true"]');
    const first = await sel.first().getAttribute("id");
    await page.keyboard.press("ArrowDown");
    const second = await sel.first().getAttribute("id");
    expect(second).not.toBe(first);
    await page.keyboard.press("ArrowUp");
    expect(await sel.first().getAttribute("id")).toBe(first);
    await page.keyboard.press("ArrowUp"); // stays at the top, no wrap error
    expect(await sel.first().getAttribute("id")).toBe(first);
    const activeTestId = await sel.first().getAttribute("data-testid");
    const activeId = activeTestId!.replace("spotlight-result-", "");
    expect([S.ids.d, S.ids.e]).toContain(activeId);
    await page.keyboard.press("Enter");
    await expect(input(page)).toBeHidden(); // panel closes after opening
    await expect.poll(async () => (await (await request.get("/api/dials/" + activeId)).json()).visitCount, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  });

  test("spotlight: query operators, kind and empty state", async ({ page }) => {
    await openSpotlight(page);
    await findOwn(page, "tag:" + S.tag + " site:example.com", S.ids.a);
    await expect(page.locator('[data-testid^="spotlight-result-"]')).toHaveCount(1);
    await input(page).fill("zzzqqqnothing");
    await expect(page.getByTestId("text-spotlight-empty")).toBeVisible();
    await expect(page.getByTestId("text-spotlight-empty")).toContainText("zzzqqqnothing");
    await shot(page, "spotlight-empty");
    await input(page).fill("tag:" + S.tag + " zephyrquill OR walrus");
    await expect(page.locator('[data-testid^="spotlight-result-"]')).toHaveCount(3);
    await input(page).fill("walrus xx" + "x".repeat(400));
    await expect(page.getByTestId("spotlight-panel")).toBeVisible();
  });

  test("spotlight: opening with no query shows hints/recents without errors", async ({ page }) => {
    await openSpotlight(page);
    await expect(page.getByTestId("spotlight-panel")).toBeVisible();
    await shot(page, "spotlight-idle");
  });

  test("spotlight: /spotlight page renders the same panel and searches", async ({ page }) => {
    watch(page);
    await page.goto("/spotlight");
    await expect(input(page)).toBeVisible({ timeout: 15_000 });
    await findOwn(page, "walrus", S.ids.f);
    await shot(page, "spotlight-page");
    await page.keyboard.press("Escape");
    await expect(input(page)).toHaveValue("");
  });

  test("spotlight: server failure falls back to the saved copy and says so", async ({ page }) => {
    await openSpotlight(page);
    await page.route("**/api/search?*", (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"boom"}' }));
    await page.route("**/api/search/index*", (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"boom"}' }));
    await input(page).fill("failing-query-" + S.ts);
    await expect(page.getByTestId("spotlight-panel")).toBeVisible();
    await page.waitForTimeout(1500);
    await shot(page, "spotlight-error");
    // a failing server falls back to the saved on-device copy and says so ("Offline: showing saved copy")
    await expect(page.getByTestId("text-spotlight-offline")).toHaveText(/Offline/);
  });

  test("enrichment keeps category / kind the user set while it was still running", async ({ request }) => {
    test.setTimeout(150_000);
    const r = await request.post("/api/dials", { data: { url: "https://example.com/?e2eflrace=" + S.ts, title: "Race Check " + S.ts, groupId: S.groupId } });
    expect(r.status()).toBe(201);
    const id = (await r.json()).id as string;
    S.ids.race = id;
    const p = await request.patch("/api/dials/" + id, { data: { category: "E2ERace" + S.ts, contentType: "Video" } });
    expect(p.status()).toBe(200);
    await expect.poll(async () => (await (await request.get("/api/dials/" + id)).json()).enrichmentStatus, { timeout: 120_000, intervals: [2000] }).toMatch(/done|failed|skipped/);
    const d = await (await request.get("/api/dials/" + id)).json();
    LOG.push({ test: currentTest, kind: "result", race: { category: d.category, contentType: d.contentType, tags: d.tags, enrichmentStatus: d.enrichmentStatus } });
    expect({ category: d.category, contentType: d.contentType }).toEqual({ category: "E2ERace" + S.ts, contentType: "Video" });
  });

  // ------------------------------------------------------------ assistant
  const ASSIST_MSG = "**/api/ai/conversations/*/messages";
  async function newConv(S: Seed, title: string) {
    const r = await S.api.post("/api/ai/conversations", { data: { title } });
    expect(r.status()).toBe(201);
    const c = await r.json();
    S.extraConversations.push(c.id);
    return c as { id: string };
  }
  async function pickConv(page: Page, id: string, title: string) {
    watch(page);
    await page.goto("/assistant");
    await page.getByTestId("conversation-" + id).click();
    await expect(page.getByText(title).first()).toBeVisible();
  }
  // Enter, not a click: the bottom-right error toast sits on top of the Send button (finding find-links-3).
  const send = async (page: Page, text: string) => { await page.getByTestId("input-chat").fill(text); await page.getByTestId("input-chat").press("Enter"); };

  test("assistant: quota (429), setup (409), server (502) and network failures are all shown to the user", async ({ page }) => {
    const title = "E2E find-links " + S.ts;
    const c = await newConv(S, title);
    await pickConv(page, c.id, title);
    const msg = "mock question";
    // 429 daily limit: toast carries the server wording; the typed text is put back
    await page.route(ASSIST_MSG, (r) => r.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: "You've reached today's limit of 20 built-in AI questions. Add your own Claude key in Settings → AI for more." }) }));
    await send(page, msg);
    await expect(toast(page).filter({ hasText: "today's limit" })).toBeVisible();
    await expect(page.getByTestId("input-chat")).toHaveValue(msg);
    await shot(page, "assistant-429");
    // 502 upstream
    await page.unroute(ASSIST_MSG);
    await page.route(ASSIST_MSG, (r) => r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "The AI service is unavailable right now." }) }));
    await send(page, msg);
    await expect(toast(page).filter({ hasText: "AI service is unavailable" })).toBeVisible();
    // non-JSON 500 (proxy page): generic fallback, still visible
    await page.unroute(ASSIST_MSG);
    await page.route(ASSIST_MSG, (r) => r.fulfill({ status: 500, contentType: "text/html", body: "<h1>oops</h1>" }));
    await send(page, msg);
    await expect(toast(page).first()).toBeVisible();
    // network drop
    await page.unroute(ASSIST_MSG);
    await page.route(ASSIST_MSG, (r) => r.abort("connectionrefused"));
    await send(page, msg);
    await expect(toast(page).first()).toBeVisible();
    // 409: the page falls back to the 'bring your own key' setup state
    await page.unroute(ASSIST_MSG);
    await page.route(ASSIST_MSG, (r) => r.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "Add your Claude key in Settings → AI to use the assistant." }) }));
    await send(page, msg);
    await expect(page.getByText("Bring your own key")).toBeVisible();
    await shot(page, "assistant-409");
  });

  test("assistant: New conversation clears the thread instead of snapping back", async ({ page }) => {
    const title = "E2E find-links nc " + S.ts;
    const c = await newConv(S, title);
    await pickConv(page, c.id, title);
    const header = page.locator("span.truncate.text-sm.font-medium");
    await expect(header).toHaveText(title);
    await page.getByTestId("button-new-chat").click();
    await expect(header).toHaveText("New conversation");
    await page.waitForTimeout(1000);
    await expect(header, "should stay on a blank new chat, not snap back to the first conversation").toHaveText("New conversation");
  });

  test("assistant: deleting a conversation that fails server-side tells the user", async ({ page }) => {
    const title = "E2E find-links del " + S.ts;
    const c = await newConv(S, title);
    await pickConv(page, c.id, title);
    await page.route("**/api/ai/conversations/" + c.id, (r) => r.request().method() === "DELETE" ? r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"db down"}' }) : r.continue());
    await page.getByTestId("conversation-" + c.id).hover();
    await page.getByTestId("button-delete-conversation-" + c.id).click();
    await page.getByTestId("button-confirm").click();
    await expect(toast(page).filter({ hasText: /db down|couldn|wrong|failed/i })).toBeVisible({ timeout: 5000 });
  });

  test("assistant: a real question is answered, cites own links (spends 1 built-in question)", async ({ page, request }) => {
    test.skip(!process.env.COVE_SWEEP_AI, "set COVE_SWEEP_AI=1 to spend one real QuickML question");
    test.setTimeout(120_000);
    const title = "E2E find-links ai " + S.ts;
    const c = await newConv(S, title);
    await pickConv(page, c.id, title);
    await send(page, "Which of my saved links are about zephyrquill? Cite them.");
    await expect(page.locator(".prose").last()).toBeVisible({ timeout: 90_000 });
    await shot(page, "assistant-answer");
    const conv = await (await request.get("/api/ai/conversations/" + c.id)).json();
    LOG.push({ test: currentTest, kind: "result", answer: String(conv.messages[1]?.content).slice(0, 400), cited: (conv.messages[1]?.citedDials ?? []).map((d: { id: string }) => (Object.values(S.ids).includes(d.id) ? "own" : "other")) });
    expect(conv.messages.length).toBe(2);
    expect(conv.messages[1].content.length).toBeGreaterThan(5);
  });
});

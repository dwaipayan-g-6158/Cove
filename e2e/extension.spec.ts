import { test, expect, chromium, type BrowserContext, type Page } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// End-to-end checks for the browser extension (new tab, popup, options page).
// Loads `extension/` unpacked in Playwright's Chromium and talks to the API server directly
// (`COVE_API`, default http://localhost:8080). The API must run with AUTH_MODE=dev: the seed calls below are made as the
// local dev user. The extension gets a real personal token, created here and removed in afterAll: the API's
// cross-origin guard only lets a request from a chrome-extension:// origin through when its token starts with `cove_`.
// Everything the tests create is removed again in afterAll.

const EXT = path.resolve(__dirname, "../extension");
const API = (process.env.COVE_API ?? "http://localhost:8080").replace(/\/$/, "");
const RUN = Date.now().toString(36);
const GROUP_NAME = `E2E ${RUN}`;
const SEED = [
  { url: `https://example.com/cove-e2e/${RUN}/alpha`, title: `Zephyrine alpha ${RUN}` },
  { url: `https://example.org/cove-e2e/${RUN}/beta`, title: `Zephyrine beta ${RUN}` },
];
const INBOX_URL = `https://example.net/cove-e2e/${RUN}/inbox`;

// The extension APIs only exist inside the browser pages; no @types/chrome in this workspace.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const chrome: any;

test.describe.configure({ mode: "serial" });

let ctx: BrowserContext;
let base: string;
let profile: string;
let groupId: number;
let inboxDialId: number | null = null;
let tokenId: string | null = null;
let secret = "";
let userName = "";
const pageErrors: string[] = [];

async function api<T = unknown>(p: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}/api${p}`, { ...init, headers: { "content-type": "application/json", ...init.headers } });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${p} → ${res.status} ${await res.text()}`);
  return (res.status === 204 ? null : await res.json()) as T;
}

async function open(file: string, opts: { popup?: boolean; init?: (arg: string) => void; arg?: string } = {}) {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(`${file}: ${e.message}`));
  if (opts.popup) await page.setViewportSize({ width: 360, height: 560 });
  if (opts.init) await page.addInitScript(opts.init, opts.arg ?? "");
  await page.goto(`${base}/${file}`);
  return page;
}

const store = (page: Page, items: Record<string, unknown>) => page.evaluate((i) => chrome.storage.local.set(i), items);
const tiles = (page: Page) => page.locator("#grid a.dial"); // skeleton placeholders are divs

test.beforeAll(async () => {
  // Seed: one group with two links, plus one link in the Inbox.
  const me = await api<{ name?: string }>("/me");
  userName = (me.name ?? "").split(/\s+/)[0] ?? "";
  const group = await api<{ id: number }>("/groups", { method: "POST", body: JSON.stringify({ name: GROUP_NAME }) });
  groupId = group.id;
  for (const d of SEED) await api("/dials", { method: "POST", body: JSON.stringify({ ...d, groupId }) });
  const inbox = await api<{ id: number }>("/dials", { method: "POST", body: JSON.stringify({ url: INBOX_URL, title: "E2E inbox item", inbox: true }) });
  inboxDialId = inbox.id;
  const tok = await api<{ token: { id: string }; secret: string }>("/tokens", { method: "POST", body: JSON.stringify({ name: `e2e ${RUN}` }) });
  tokenId = tok.token.id;
  secret = tok.secret;

  profile = fs.mkdtempSync(path.join(os.tmpdir(), "cove-ext-e2e-"));
  ctx = await chromium.launchPersistentContext(profile, {
    channel: "chromium", // the full Chromium build supports extensions in headless mode
    headless: true,
    viewport: { width: 1440, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  let [sw] = ctx.serviceWorkers();
  sw ??= await ctx.waitForEvent("serviceworker");
  base = `chrome-extension://${new URL(sw.url()).host}`;
  // A fresh install opens the options page by itself (background.js onInstalled). Wait for it and
  // close it, or it can take over a tab a test is navigating.
  const isOptions = (p: Page) => p.url().endsWith("/options.html");
  const optionsTab = ctx.pages().find(isOptions) ?? (await ctx.waitForEvent("page", { predicate: isOptions, timeout: 5_000 }).catch(() => null));
  await optionsTab?.close();
});

test.afterAll(async () => {
  await ctx?.close();
  if (profile) fs.rmSync(profile, { recursive: true, force: true });
  // Deleting the group also deletes its links.
  if (groupId) await api(`/groups/${groupId}`, { method: "DELETE" }).catch(() => {});
  if (inboxDialId) await api(`/dials/${inboxDialId}`, { method: "DELETE" }).catch(() => {});
  if (tokenId) await api(`/tokens/${tokenId}`, { method: "DELETE" }).catch(() => {});
});

test.afterEach(() => {
  expect(pageErrors, "uncaught page errors").toEqual([]);
});

test("not connected: new tab and popup ask to connect", async () => {
  const nt = await open("newtab.html");
  await expect(nt.locator("#connect")).toBeVisible();
  const pop = await open("popup.html", { popup: true });
  await expect(pop.locator("#connect")).toBeVisible();
  await pop.close();
  await nt.close();
});

test.describe("connected", () => {
  let nt: Page;

  test.beforeAll(async () => {
    nt = await open("newtab.html");
    await store(nt, { server: API, token: secret, activeGroupId: groupId });
    await nt.reload();
    await expect(tiles(nt)).toHaveCount(SEED.length, { timeout: 15_000 });
  });

  test("new tab: hero, group pills, inbox, widgets, footer", async () => {
    await expect(nt.locator("#connect")).toBeHidden();
    await expect(nt.locator("#clock")).toHaveText(/\d{1,2}:\d{2}/);
    await expect(nt.locator("#clock")).not.toContainText("null");
    await expect(nt.locator("#greeting")).toContainText(/Good|Hello|Hi/);
    if (userName) await expect(nt.locator("#greeting")).toContainText(userName);
    await expect(nt.locator("#tabs").getByRole("tab", { name: GROUP_NAME })).toHaveAttribute("aria-selected", "true");
    await expect(nt.locator("#inbox-badge")).toHaveText(/\d/);
    await expect(nt.locator("#nudge")).toBeVisible();
    await expect(nt.locator("#widgets > *")).toHaveCount(3); // recent, rediscover, week
    expect(await nt.locator("#quick-links a").count()).toBeGreaterThanOrEqual(4);
    expect(await nt.locator("#brand").getAttribute("href")).toMatch(new RegExp(`^${API}`));
    const spills = await nt.evaluate(() => [...document.querySelectorAll(".widget")].some((w) => w.scrollWidth > w.clientWidth + 1));
    expect(spills, "widget content spills out of its card").toBe(false);
  });

  test("new tab: Open Cove menu links to the web app", async () => {
    await nt.click("#apps-btn");
    const menu = nt.locator("#apps-menu");
    await expect(menu).toBeVisible();
    const hrefs = await menu.locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
    expect(hrefs.length).toBeGreaterThanOrEqual(7);
    for (const h of hrefs) expect(h.startsWith(API)).toBe(true);
    await nt.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  });

  test("new tab: tile hover actions", async () => {
    await tiles(nt).first().hover();
    expect(await nt.locator("#grid .actions button").count()).toBeGreaterThan(0);
  });

  test("new tab: keyboard search, Esc and zen mode", async () => {
    await nt.mouse.click(5, 5);
    await nt.keyboard.press("/");
    await expect(nt.locator("#q")).toBeFocused();
    await nt.keyboard.type("Zephyrine");
    await expect(nt.locator("#results")).toBeVisible();
    await expect(nt.locator("#results")).toContainText("Zephyrine");
    await nt.keyboard.press("Escape");
    await nt.keyboard.press("Escape");
    await expect(nt.locator("#results")).toBeHidden();

    await nt.keyboard.press("z");
    await expect.poll(() => nt.evaluate(() => document.documentElement.classList.contains("zen") || document.body.classList.contains("zen"))).toBe(true);
    await nt.keyboard.press("z");
    await expect.poll(() => nt.evaluate(() => document.documentElement.classList.contains("zen") || document.body.classList.contains("zen"))).toBe(false);
  });

  test("new tab: Customize drawer changes apply live and persist", async () => {
    const drawer = nt.locator("#drawer");
    await nt.keyboard.press(",");
    await expect(drawer).toHaveAttribute("aria-hidden", "false");
    await nt.locator('label.setting:has(input[data-pref="widgets.scratch"])').click();
    await expect(nt.locator("#widgets > *")).toHaveCount(4);
    await nt.click('#bg-kind button[data-v="solid"]');
    await expect.poll(() => nt.evaluate(async () => (await chrome.storage.local.get("ntPrefs")).ntPrefs?.background?.kind)).toBe("solid");
    await nt.click("#drawer-close");
    await expect(drawer).toHaveAttribute("aria-hidden", "true");

    await nt.locator("#widgets textarea").first().fill("e2e note");
    await expect.poll(() => nt.evaluate(async () => JSON.stringify((await chrome.storage.local.get("ntScratch")).ntScratch ?? ""))).toContain("e2e note");

    const second = await open("newtab.html");
    await expect(second.locator("#widgets > *")).toHaveCount(4);
    await second.close();
    await nt.evaluate(() => chrome.storage.local.remove(["ntPrefs", "ntScratch"]));
  });

  test("new tab: no sideways scroll at 800px", async () => {
    await nt.setViewportSize({ width: 800, height: 900 });
    await nt.reload();
    await expect(tiles(nt).first()).toBeVisible();
    expect(await nt.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
    await nt.setViewportSize({ width: 1440, height: 900 });
  });

  test("popup: unsavable page shows the dashboard, not a URL form", async () => {
    const pop = await open("popup.html", { popup: true });
    await expect(pop.locator("#dash")).toBeVisible();
    await expect(pop.locator("#foot a")).toHaveCount(5);
    await expect(pop.locator('input[type="url"], #url')).toHaveCount(0);
    await pop.close();
  });

  test("popup: save to Inbox, then Undo removes it from the server", async () => {
    const url = `https://example.com/cove-e2e/${RUN}/saved`;
    const pop = await open("popup.html", {
      popup: true,
      arg: url,
      init: (u) => {
        const orig = chrome.tabs.query.bind(chrome.tabs);
        chrome.tabs.query = async (q: { active?: boolean }) =>
          q?.active ? [{ id: 1, url: u, title: "Cove E2E test page", favIconUrl: "" }] : orig(q);
        window.close = () => {};
      },
    });
    await expect(pop.locator("#form")).toBeVisible();
    await expect(pop.locator("#title")).toHaveValue("Cove E2E test page");
    await expect(pop.locator("#domain")).toContainText("example.com");
    await expect(pop.locator("#note")).toBeHidden();
    await pop.click("#add-note");
    await expect(pop.locator("#note")).toBeVisible();
    await pop.fill("#note", "temporary e2e");
    await pop.click("#save");
    await expect(pop.locator("#done")).toBeVisible({ timeout: 10_000 });

    const inInbox = async () => (await api<{ items: { id: number; url: string }[] }>("/dials?inbox=true&limit=500")).items.find((d) => d.url === url);
    const saved = await inInbox();
    expect(saved, "saved link is in the Inbox on the server").toBeTruthy();

    await pop.click("#undo");
    await expect(pop.locator("#form")).toBeVisible({ timeout: 10_000 });
    await expect.poll(async () => Boolean(await inInbox())).toBe(false);
    await pop.close();
  });

  test("popup: knows when the page is already saved", async () => {
    const pop = await open("popup.html", {
      popup: true,
      arg: SEED[0]!.url,
      init: (u) => {
        chrome.tabs.query = async () => [{ id: 1, url: u, title: "Saved page", favIconUrl: "" }];
      },
    });
    await expect(pop.locator("#already")).toBeVisible();
    await expect(pop.locator("#already-text")).toContainText(GROUP_NAME);
    await expect(pop.locator("#save-label")).toHaveText("Save again");
    await pop.close();
  });

  test("options: shows the account and connection status", async () => {
    const opt = await open("options.html");
    await expect(opt.locator("body")).toContainText(/connected/i);
    if (userName) await expect(opt.locator("body")).toContainText(userName);
    await opt.close();
  });

  test("offline: cached tiles still show, with a Retry notice", async () => {
    await store(nt, { server: "http://localhost:59999" });
    await nt.reload();
    await expect(tiles(nt)).toHaveCount(SEED.length);
    await expect(nt.locator("#toast")).toBeVisible();
    await expect(nt.locator("#toast")).toContainText(/Offline/i);
  });

  test("bad token: asks to reconnect", async () => {
    await store(nt, { server: API, token: "cove_invalid_e2e" });
    await nt.reload();
    await expect(nt.locator("#toast")).toBeVisible({ timeout: 10_000 });
    await expect(nt.locator("#toast")).toContainText(/token/i);
  });
});

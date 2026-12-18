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

// Brightest 16x16 block of what the page currently shows, as mean relative luminance (0 black, 1 white).
async function maxBlockLuminance(page: Page): Promise<number> {
  const png = (await page.screenshot()).toString("base64");
  return page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bmp, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const lin = (v: number) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    let max = 0;
    for (let by = 0; by < canvas.height; by += 16) {
      for (let bx = 0; bx < canvas.width; bx += 16) {
        let sum = 0;
        let n = 0;
        for (let y = by; y < Math.min(by + 16, canvas.height); y++) {
          for (let x = bx; x < Math.min(bx + 16, canvas.width); x++) {
            const i = (y * canvas.width + x) * 4;
            sum += 0.2126 * lin(data[i]) + 0.7152 * lin(data[i + 1]) + 0.0722 * lin(data[i + 2]);
            n++;
          }
        }
        max = Math.max(max, sum / n);
      }
    }
    return max;
  }, png);
}

async function withExtraGroups<T>(n: number, fn: () => Promise<T>): Promise<T> {
  const ids: number[] = [];
  try {
    for (let i = 1; i <= n; i++) {
      const g = await api<{ id: number }>("/groups", { method: "POST", body: JSON.stringify({ name: `Tabs ${RUN} ${String(i).padStart(2, "0")} group` }) });
      ids.push(g.id);
    }
    return await fn();
  } finally {
    for (const id of ids) await api(`/groups/${id}`, { method: "DELETE" }).catch(() => {});
  }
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

test("Focus Mode blocked page loads nothing from outside the extension", async () => {
  const page = await ctx.newPage();
  const outside: string[] = [];
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) outside.push(r.url());
  });
  page.on("pageerror", (e) => pageErrors.push(`blocked.html: ${e.message}`));
  await page.goto(`${base}/blocked.html?site=example.com`);
  await expect(page.locator("h1")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(outside, "no request leaves the extension").toEqual([]);
  await expect.poll(() => page.evaluate(() => document.fonts.check('16px "Geist"')), "the bundled font renders the page").toBe(true);
  await page.close();
});

// WCAG contrast of an element's text/icon colour against the glass card (--glass-strong) it sits on, laid over the wallpaper.
async function glassContrast(page: Page, selector: string): Promise<number> {
  return page.evaluate((sel) => {
    const parse = (c: string): [number, number, number, number] => {
      const n = (c.match(/-?[\d.]+%?/g) ?? []).map((v) => (v.endsWith("%") ? parseFloat(v) / 100 : parseFloat(v)));
      if (c.startsWith("color(")) return [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1];
      return [n[0], n[1], n[2], n[3] ?? 1];
    };
    const lum = ([r, g, b]: number[]) => {
      const l = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
    };
    const probe = document.createElement("div");
    probe.style.background = "var(--glass-strong)";
    document.body.append(probe);
    const glass = parse(getComputedStyle(probe).backgroundColor);
    probe.remove();
    const wall = parse(getComputedStyle(document.getElementById("bg")!).backgroundColor);
    const bg = [0, 1, 2].map((i) => glass[i] * glass[3] + wall[i] * (1 - glass[3]));
    const fg = parse(getComputedStyle(document.querySelector(sel)!).color);
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
  }, selector);
}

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

  test("new tab: Open Cove menu footer keeps a long address on one line", async () => {
    await nt.setViewportSize({ width: 1872, height: 902 });
    await nt.click("#apps-btn");
    const hostEl = nt.locator("#apps-menu .menu-foot > span");
    await expect(hostEl).toBeVisible();
    await expect(hostEl).toHaveAttribute("title", /\S/);
    expect(await hostEl.getAttribute("title")).toBe(await hostEl.textContent());
    await hostEl.evaluate((s) => {
      s.textContent = "cove-50048971132.development.catalystappsail.in";
    });
    const m = await nt.evaluate(() => {
      const menu = document.querySelector("#apps-menu")!.getBoundingClientRect();
      const span = document.querySelector("#apps-menu .menu-foot > span")!;
      const link = document.querySelector("#apps-menu .menu-foot > a")!.getBoundingClientRect();
      return { hostH: span.getBoundingClientRect().height, linkH: link.height, lineH: parseFloat(getComputedStyle(span).lineHeight), linkRight: link.right, menuRight: menu.right };
    });
    expect(m.hostH).toBeLessThanOrEqual(m.lineH * 1.5);
    expect(m.linkH).toBeLessThanOrEqual(m.lineH * 1.5);
    expect(m.linkRight).toBeLessThanOrEqual(m.menuRight - 8);
    await nt.keyboard.press("Escape");
    await nt.setViewportSize({ width: 1440, height: 900 });
  });

  test("new tab: 14 groups share one row, line up with the grid, and scroll", async () => {
    await nt.setViewportSize({ width: 1872, height: 902 });
    const strip = nt.locator("#tabs-scroll");
    const tabs = nt.locator("#tabs-scroll [role=tab]");
    const before = await nt.locator("#tabs [role=tab]").count();
    const scrollLeft = () => strip.evaluate((e) => e.scrollLeft);
    const fades = () => strip.evaluate((e) => ({ l: e.classList.contains("fade-l"), r: e.classList.contains("fade-r") }));
    const activeInside = () =>
      nt.evaluate(() => {
        const s = document.querySelector("#tabs-scroll")!.getBoundingClientRect();
        const a = document.querySelector('#tabs-scroll [aria-selected="true"]')?.getBoundingClientRect();
        return !!a && a.left >= s.left - 1 && a.right <= s.right + 1;
      });
    try {
      await withExtraGroups(13, async () => {
        await nt.reload();
        await expect.poll(() => tabs.count()).toBeGreaterThanOrEqual(14);
        // 1. one row
        const tops = await tabs.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
        expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
        // 2 + 3. the pill spans the grid; Manage sits pinned after the strip, inside the pill
        const r = await nt.evaluate(() => {
          const rect = (s: string) => {
            const b = document.querySelector(s)!.getBoundingClientRect();
            return { left: b.left, right: b.right };
          };
          return { tabs: rect("#tabs"), grid: rect("#grid"), scroll: rect("#tabs-scroll"), manage: rect("#tabs-manage") };
        });
        expect(Math.abs(r.tabs.left - r.grid.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(r.tabs.right - r.grid.right)).toBeLessThanOrEqual(1);
        await expect(nt.locator("#tabs-manage")).toBeVisible();
        expect(r.manage.left).toBeGreaterThanOrEqual(r.scroll.right - 1);
        expect(r.manage.right).toBeLessThanOrEqual(r.tabs.right);
        // 4. fade edges follow the scroll position
        await expect.poll(fades).toEqual({ l: false, r: true });
        await strip.evaluate((e) => {
          e.scrollLeft = e.scrollWidth;
        });
        await expect.poll(fades).toEqual({ l: true, r: false });
        // 5. the page itself never scrolls sideways
        expect(await nt.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        // 6. a vertical wheel over the strip scrolls it sideways, not the page
        await strip.evaluate((e) => {
          e.scrollLeft = 0;
        });
        const sb = (await strip.boundingBox())!;
        await nt.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
        await nt.mouse.wheel(0, 200);
        await expect.poll(scrollLeft).toBeGreaterThan(0);
        expect(await nt.evaluate(() => window.scrollY)).toBe(0);
        // 6b. Ctrl+wheel is the browser's zoom gesture: the strip leaves it alone, while a plain wheel is still taken
        const wheelTaken = (ctrl: boolean) => strip.evaluate((e, c) => !e.dispatchEvent(new WheelEvent("wheel", { deltaY: 200, ctrlKey: c, bubbles: true, cancelable: true })), ctrl);
        const before6b = await scrollLeft();
        expect(await wheelTaken(true), "Ctrl+wheel is left to browser zoom").toBe(false);
        expect(await scrollLeft()).toBe(before6b);
        expect(await wheelTaken(false), "a plain wheel still scrolls the strip").toBe(true);
        // 7. clicking a fully visible tab does not make the strip jump
        const mid = await strip.evaluate((el) => {
          const s = el.getBoundingClientRect();
          const cx = s.left + s.width / 2;
          let best = -1;
          let bd = Infinity;
          [...el.querySelectorAll("[role=tab]")].forEach((t, i) => {
            const b = t.getBoundingClientRect();
            const d = Math.abs(b.left + b.width / 2 - cx);
            if (b.left >= s.left && b.right <= s.right && d < bd) {
              bd = d;
              best = i;
            }
          });
          return best;
        });
        expect(mid).toBeGreaterThanOrEqual(0);
        const before7 = await scrollLeft();
        await tabs.nth(mid).click();
        await expect(tabs.nth(mid)).toHaveAttribute("aria-selected", "true");
        expect(Math.abs((await scrollLeft()) - before7)).toBeLessThanOrEqual(2);
        // 7b. a fully visible tab sitting under the fade edge is nudged clear of it, not re-centred
        await strip.evaluate((e) => {
          e.scrollLeft = 0;
        });
        const edgeIdx = await strip.evaluate((el) => {
          const s = el.getBoundingClientRect();
          const all = [...el.querySelectorAll("[role=tab]")];
          const i = all.findIndex((t) => t.getBoundingClientRect().right >= s.right - 10);
          el.scrollLeft += all[i].getBoundingClientRect().right - (s.right - 10); // its right edge now sits 10px inside the strip
          return i;
        });
        expect(edgeIdx).toBeGreaterThan(0);
        const before7b = await scrollLeft();
        await tabs.nth(edgeIdx).dispatchEvent("click"); // a DOM click, so Playwright does not scroll it first
        await expect(tabs.nth(edgeIdx)).toHaveAttribute("aria-selected", "true");
        expect(Math.abs((await scrollLeft()) - before7b), "nudged clear of the fade, not re-centred").toBeLessThanOrEqual(32);
        // 8. selecting an off-screen tab brings it fully into view (a DOM click, so Playwright does not scroll it first)
        await strip.evaluate((e) => {
          e.scrollLeft = 0;
        });
        const lastTitle = await tabs.last().getAttribute("title");
        await tabs.last().dispatchEvent("click");
        await expect(tabs.last()).toHaveAttribute("aria-selected", "true");
        await expect.poll(activeInside).toBe(true);
        // 9. a group that is off-screen on load is scrolled into view
        await nt.reload();
        await expect.poll(() => tabs.count()).toBeGreaterThanOrEqual(14);
        await expect(nt.locator('#tabs-scroll [aria-selected="true"]')).toHaveAttribute("title", lastTitle!);
        await expect.poll(activeInside).toBe(true);
        // 10. a round trip through zen mode (which hides the strip) keeps the active group in view
        const zenOn = () => nt.evaluate(() => document.documentElement.classList.contains("zen"));
        await nt.mouse.click(5, 5);
        await nt.keyboard.press("z");
        await expect.poll(zenOn).toBe(true);
        await nt.keyboard.press("z");
        await expect.poll(zenOn).toBe(false);
        await expect.poll(activeInside).toBe(true);
        // 11. loaded in Zen mode (the strip is hidden) with an off-screen group active: leaving Zen brings it into view
        await store(nt, { ntPrefs: { zen: true } });
        await nt.reload();
        await expect.poll(() => tabs.count()).toBeGreaterThanOrEqual(14);
        await nt.mouse.click(5, 5);
        await nt.keyboard.press("z");
        await expect.poll(zenOn).toBe(false);
        await expect.poll(activeInside).toBe(true);
        await expect.poll(fades).toMatchObject({ l: true });
        await nt.evaluate(() => chrome.storage.local.remove("ntPrefs"));
      });
      // the extra groups are gone again: back to a short strip that hugs its content, without fade edges
      await store(nt, { activeGroupId: groupId });
      await nt.reload();
      await expect.poll(() => tabs.count()).toBe(before);
      expect(await fades()).toEqual({ l: false, r: false });
      const w = await nt.evaluate(() => ({ tabs: document.querySelector("#tabs")!.getBoundingClientRect().width, grid: document.querySelector("#grid")!.getBoundingClientRect().width }));
      expect(w.tabs).toBeLessThan(w.grid);
    } finally {
      await nt.setViewportSize({ width: 1440, height: 900 });
    }
  });

  test("new tab: a group name wider than the strip is cut with an ellipsis, and its whole tab scrolls into view", async () => {
    const name = `${RUN} a group name that is far wider than a narrow strip, so it has to be cut`.slice(0, 80);
    const g = await api<{ id: number }>("/groups", { method: "POST", body: JSON.stringify({ name }) });
    try {
      await nt.setViewportSize({ width: 480, height: 800 });
      await nt.reload();
      const tab = nt.locator("#tabs-scroll [role=tab]").filter({ hasText: name });
      await expect(tab).toHaveCount(1);
      await tab.dispatchEvent("click"); // a DOM click, so Playwright does not scroll it first
      await expect(tab).toHaveAttribute("aria-selected", "true");
      const measure = () =>
        nt.evaluate(() => {
          const s = document.querySelector("#tabs-scroll")!.getBoundingClientRect();
          const t = document.querySelector('#tabs-scroll [aria-selected="true"]')!;
          const b = t.getBoundingClientRect();
          const label = t.querySelector("span:not(.count)") as HTMLElement;
          return { stripW: s.width, tabW: b.width, inside: b.left >= s.left - 1 && b.right <= s.right + 1, cut: label.scrollWidth > label.clientWidth, overflow: getComputedStyle(label).textOverflow, text: label.textContent };
        });
      await expect.poll(async () => (await measure()).stripW).toBeGreaterThan(0);
      const m = await measure();
      expect(m.tabW, "the tab is no wider than the strip").toBeLessThanOrEqual(m.stripW);
      expect(m.cut, "the name is cut to fit").toBe(true);
      expect(m.overflow).toBe("ellipsis");
      await expect.poll(async () => (await measure()).inside, "the whole tab is in view").toBe(true);
      expect(m.text, "the full name is still in the page").toBe(name);
      expect(await tab.getAttribute("title"), "hover title carries the full name").toContain(name);
    } finally {
      await api(`/groups/${g.id}`, { method: "DELETE" }).catch(() => {});
      await store(nt, { activeGroupId: groupId });
      await nt.setViewportSize({ width: 1440, height: 900 });
      await nt.reload();
      await expect(tiles(nt)).toHaveCount(SEED.length, { timeout: 15_000 });
    }
  });

  test("new tab: with no groups cached the pill stays hidden while they load, and when they never arrive", async () => {
    const keep = await nt.evaluate(async () => (await chrome.storage.local.get("groups")).groups);
    expect(keep, "the earlier tests cached the groups").toBeTruthy();
    const groupsReq = /\/api\/groups(\?|$)/;
    const fresh = async () => {
      const p = await ctx.newPage();
      p.on("pageerror", (e) => pageErrors.push(`newtab: ${e.message}`));
      return p;
    };
    try {
      await nt.evaluate(() => chrome.storage.local.remove("groups"));
      // loading: the answer is held back, the page has got as far as its placeholders
      const slow = await fresh();
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      await slow.route(groupsReq, async (route) => {
        await gate;
        await route.continue();
      });
      await slow.goto(`${base}/newtab.html`);
      await expect(slow.locator("#grid .skeleton").first()).toBeVisible();
      await expect(slow.locator("#tabs"), "no Manage-only pill while loading").toBeHidden();
      release();
      await expect(slow.locator("#tabs")).toBeVisible();
      await expect(slow.locator("#tabs-scroll [role=tab]").first()).toBeVisible();
      await slow.close();
      // failed: the groups never arrive
      await nt.evaluate(() => chrome.storage.local.remove("groups"));
      const down = await fresh();
      await down.route(groupsReq, (route) => route.abort());
      await down.goto(`${base}/newtab.html`);
      await expect(down.locator("#toast")).toContainText(/Offline/i, { timeout: 10_000 });
      await expect(down.locator("#tabs"), "no Manage-only pill after a failed load").toBeHidden();
      await down.close();
    } finally {
      await nt.evaluate((g) => chrome.storage.local.set({ groups: g }), keep);
    }
  });

  test("new tab: Framed tile style (white card, 16:9 picture, centred name) and its Customize button", async () => {
    const before = await api<{ dialStyle: string; themeMode: string }>("/settings");
    try {
      await api("/settings", { method: "PATCH", body: JSON.stringify({ dialStyle: "frame", themeMode: "dark" }) });
      await nt.reload();
      await expect(tiles(nt)).toHaveCount(SEED.length, { timeout: 15_000 });
      const first = nt.locator("#grid a.dial.framed").first();
      await expect(first).toBeVisible();
      await expect(nt.locator("#grid a.dial.framed")).toHaveCount(SEED.length);
      const m = await first.evaluate((a) => {
        const card = getComputedStyle(a);
        const thumb = a.querySelector(".thumb")!.getBoundingClientRect();
        const meta = a.querySelector(".meta") as HTMLElement;
        return { bg: card.backgroundColor, radius: card.borderTopLeftRadius, ratio: thumb.width / thumb.height, metaColor: getComputedStyle(meta).color, metaHeight: meta.getBoundingClientRect().height };
      });
      expect(m.bg, "the frame stays white even in the dark theme").toBe("rgb(255, 255, 255)");
      expect(m.radius).toBe("2px");
      expect(m.ratio).toBeCloseTo(16 / 9, 1);
      expect(m.metaColor).toBe("rgb(32, 33, 36)");
      expect(m.metaHeight).toBeCloseTo(37, 0);
      await openDrawer();
      await expect(nt.locator('#dial-style button[data-v="frame"]')).toHaveText("Framed");
      await nt.click("#drawer-close");
    } finally {
      await api("/settings", { method: "PATCH", body: JSON.stringify({ dialStyle: before.dialStyle, themeMode: before.themeMode }) }).catch(() => {});
      await resetPrefs();
    }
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

  const bgPrefs = () => nt.evaluate(async () => (await chrome.storage.local.get("ntPrefs")).ntPrefs?.background);
  // The animations that run on the scene's layers: how many, their state, cycle length and animated properties.
  const layerAnims = () =>
    nt.evaluate(() =>
      [...document.querySelectorAll("#bg > .layer")]
        .flatMap((l) => l.getAnimations())
        .map((a) => {
          const fx = a.effect as KeyframeEffect;
          const props = new Set(fx.getKeyframes().flatMap((k) => Object.keys(k)));
          for (const ignore of ["offset", "easing", "composite", "computedOffset"]) props.delete(ignore);
          return { state: a.playState, duration: Number(fx.getTiming().duration), props: [...props] };
        }),
    );
  const openDrawer = async () => {
    await nt.keyboard.press(",");
    await expect(nt.locator("#drawer")).toHaveAttribute("aria-hidden", "false");
  };
  const resetPrefs = async () => {
    await nt.evaluate(() => chrome.storage.local.remove("ntPrefs"));
    await nt.reload();
    await expect(tiles(nt)).toHaveCount(SEED.length, { timeout: 15_000 });
  };

  test("new tab: Calm mounts a scene that keeps running while Dim changes", async () => {
    try {
      await openDrawer();
      await nt.click('#bg-kind button[data-v="calm"]');
      await expect.poll(async () => (await bgPrefs())?.kind).toBe("calm");
      await expect(nt.locator('#bg[data-scene="mist"]')).toHaveCount(1);
      await expect(nt.locator("#bg > .layer")).toHaveCount(3);
      await expect(nt.locator("html")).toHaveClass(/custom-bg/);
      await expect(nt.locator("html")).toHaveClass(/on-photo/);
      await expect(nt.locator('#calm-scenes button[data-v="mist"]')).toHaveAttribute("aria-pressed", "true");
      await expect(nt.locator("#bg-dim")).toBeVisible();
      const anims = await layerAnims();
      expect(anims.length).toBeGreaterThanOrEqual(3);
      for (const a of anims) {
        expect(a.state).toBe("running");
        expect(a.duration).toBeGreaterThanOrEqual(40_000);
        expect(a.duration).toBeLessThanOrEqual(120_000);
        for (const p of a.props) expect(["transform", "opacity"]).toContain(p);
      }
      // Dragging Dim fires many events: the same layers must keep running, not restart.
      const t0 = await nt.evaluate(() => {
        const layer = document.querySelector("#bg > .layer") as HTMLElement;
        layer.dataset.probe = "1";
        return Number(layer.getAnimations()[0].currentTime);
      });
      await nt.locator("#bg-dim").fill("0.5");
      await expect.poll(async () => (await bgPrefs())?.dim).toBe(0.5);
      const t1 = await nt.evaluate(() => {
        const layer = document.querySelector('#bg > .layer[data-probe="1"]');
        return layer ? Number(layer.getAnimations()[0].currentTime) : null;
      });
      expect(t1, "the probed layer was replaced").not.toBeNull();
      expect(t1!).toBeGreaterThanOrEqual(t0);
    } finally {
      await resetPrefs();
    }
  });

  test("new tab: Calm stands still under reduced motion and stays readable", async () => {
    try {
      await nt.bringToFront();
      await nt.emulateMedia({ reducedMotion: "reduce" });
      await openDrawer();
      await nt.click('#bg-kind button[data-v="calm"]');
      for (const id of ["mist", "tide", "ripples", "fireflies"]) {
        await nt.click(`#calm-scenes button[data-v="${id}"]`);
        await expect(nt.locator(`#bg[data-scene="${id}"]`)).toHaveCount(1);
        await expect.poll(async () => (await layerAnims()).length, id).toBe(0);
        // With nothing animating, each layer shows its resting look. It must be as dark as the moving scene, or the clock and greeting lose contrast.
        const hide = await nt.addStyleTag({ content: "body > :not(#bg) { visibility: hidden !important; }" });
        try {
          await nt.waitForTimeout(120);
          expect(await maxBlockLuminance(nt), `${id} at rest`).toBeLessThanOrEqual(0.12);
        } finally {
          await hide.evaluate((s) => (s as HTMLElement).remove());
        }
      }
    } finally {
      await nt.emulateMedia({ reducedMotion: null });
      await resetPrefs();
    }
  });

  test("new tab: an unknown Calm scene shows Mist, and leaving Calm clears the layers", async () => {
    try {
      await store(nt, { ntPrefs: { background: { kind: "calm", scene: "nope" } } });
      await nt.reload();
      await expect(nt.locator('#bg[data-scene="mist"]')).toHaveCount(1);
      await openDrawer();
      await nt.click('#bg-kind button[data-v="solid"]');
      await expect(nt.locator("#bg")).not.toHaveAttribute("data-scene", /.*/);
      await expect(nt.locator("#bg > *")).toHaveCount(0);
      expect(await layerAnims()).toHaveLength(0);
      await nt.click('#bg-kind button[data-v="calm"]');
      await expect(nt.locator('#bg[data-scene="mist"]')).toHaveCount(1);
      await expect(nt.locator("#bg > .layer")).toHaveCount(3);
    } finally {
      await resetPrefs();
    }
  });

  test("new tab: a light theme over a dark wallpaper keeps its icons visible", async () => {
    // Paper (light) has a near-black accent. On a dark wallpaper the glass cards turn dark, so an accent taken
    // from the light palette would vanish into them: the menu, search and Manage icons all use it.
    const before = await api<{ themeId: string; themeMode: string; accent: string }>("/settings");
    try {
      await api("/settings", { method: "PATCH", body: JSON.stringify({ themeId: "paper", themeMode: "light", accent: "theme" }) });
      await store(nt, { ntPrefs: { background: { kind: "sample" } } });
      await nt.reload();
      await expect(tiles(nt)).toHaveCount(SEED.length, { timeout: 15_000 });
      await expect(nt.locator("html")).toHaveClass(/on-photo/);
      await expect(nt.locator("html")).not.toHaveClass(/dark/);
      for (const sel of [".search .ico", ".menu .tile-ico", ".tab.manage"]) {
        await expect.poll(() => glassContrast(nt, sel), `${sel} against the glass`).toBeGreaterThanOrEqual(3);
      }
    } finally {
      await api("/settings", { method: "PATCH", body: JSON.stringify({ themeId: before.themeId, themeMode: before.themeMode, accent: before.accent }) }).catch(() => {});
      await resetPrefs();
    }
  });

  test("new tab: a picked accent still wins over a dark wallpaper", async () => {
    const before = await api<{ themeId: string; themeMode: string; accent: string }>("/settings");
    try {
      await api("/settings", { method: "PATCH", body: JSON.stringify({ themeId: "paper", themeMode: "light", accent: "coral" }) });
      await store(nt, { ntPrefs: { background: { kind: "sample" } } });
      await nt.reload();
      await expect(tiles(nt)).toHaveCount(SEED.length, { timeout: 15_000 });
      await expect(nt.locator("html")).toHaveClass(/on-photo/);
      await expect(nt.locator(".search .ico")).toHaveCSS("color", "rgb(201, 64, 79)"); // coral
      // The text on the accent (the open-tab badge) keeps the light theme's colour: the dark palette's would be near-black on coral.
      expect(await nt.evaluate(() => document.documentElement.style.getPropertyValue("--primary-ink"))).toBe("#FFFDF8");
    } finally {
      await api("/settings", { method: "PATCH", body: JSON.stringify({ themeId: before.themeId, themeMode: before.themeMode, accent: before.accent }) }).catch(() => {});
      await resetPrefs();
    }
  });

  test("new tab: five style buttons fit the Customize panel", async () => {
    try {
      await openDrawer();
      await expect(nt.locator("#bg-kind button")).toHaveCount(5);
      const m = await nt.evaluate(() => {
        const body = document.querySelector("#drawer .drawer-body")!;
        const seg = document.querySelector("#bg-kind")!.getBoundingClientRect();
        return { overflow: body.scrollWidth - body.clientWidth, segRight: seg.right, bodyRight: body.getBoundingClientRect().right };
      });
      expect(m.overflow).toBeLessThanOrEqual(1);
      expect(m.segRight).toBeLessThanOrEqual(m.bodyRight);
      // all five share one row (the row is a `seg wrap`; the page-layout class `.wrap` must not pad it)
      const tops = await nt.locator("#bg-kind button").evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().top)));
      expect(new Set(tops).size, "the five style buttons share one row").toBe(1);
    } finally {
      await resetPrefs();
    }
  });

  test("new tab: every Calm scene runs slowly and keeps text readable", async () => {
    // an extension page can import its own module; a string keeps the test transpiler from rewriting the import()
    const scenes = (await nt.evaluate("import('./lib/calm.js').then((m) => m.CALM_SCENES.map(({ id, layers }) => ({ id, layers })))")) as { id: string; layers: number }[];
    expect(scenes).toEqual([
      { id: "mist", layers: 3 },
      { id: "tide", layers: 3 },
      { id: "ripples", layers: 3 },
      { id: "fireflies", layers: 14 },
    ]);
    await nt.bringToFront();
    try {
      await openDrawer();
      await nt.click('#bg-kind button[data-v="calm"]'); // shows the scene swatches
      for (const { id, layers } of scenes) {
        await nt.click(`#calm-scenes button[data-v="${id}"]`);
        await expect(nt.locator(`#bg[data-scene="${id}"]`)).toHaveCount(1);
        await expect(nt.locator("#bg > .layer")).toHaveCount(layers);
        const perLayer = await nt.evaluate(() => [...document.querySelectorAll("#bg > .layer")].map((l) => l.getAnimations().length));
        expect(perLayer.every((n) => n >= 1), `${id}: every layer animates`).toBe(true);
        for (const a of await layerAnims()) {
          expect(a.state, id).toBe("running");
          expect(a.duration, id).toBeGreaterThanOrEqual(40_000);
          expect(a.duration, id).toBeLessThanOrEqual(120_000);
          for (const p of a.props) expect(["transform", "opacity"], id).toContain(p);
        }
        // Readability: show only the background (the page's own content and the drawer hidden), freeze every layer at
        // five points of its cycle, and find the brightest 16x16 block. 0.12 keeps white text at 6.2:1 or better.
        const hide = await nt.addStyleTag({ content: "body > :not(#bg) { visibility: hidden !important; }" });
        try {
          for (const phase of [0, 0.25, 0.5, 0.75, 1]) {
            await nt.evaluate((ph) => {
              for (const l of document.querySelectorAll("#bg > .layer")) {
                for (const a of l.getAnimations()) {
                  const t = (a.effect as KeyframeEffect).getTiming();
                  a.pause();
                  // every layer at the same point of its own cycle: the delay is undone, and four whole cycles are added so a
                  // negative delay never puts the animation before its start (where it would show unanimated, at full opacity)
                  a.currentTime = (ph + 4) * Number(t.duration) + Number(t.delay ?? 0);
                }
              }
            }, phase);
            await nt.waitForTimeout(120); // let the frozen frame paint
            expect(await maxBlockLuminance(nt), `${id} at ${phase}`).toBeLessThanOrEqual(0.12);
          }
        } finally {
          await hide.evaluate((s) => (s as HTMLElement).remove());
        }
      }
    } finally {
      await resetPrefs();
    }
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

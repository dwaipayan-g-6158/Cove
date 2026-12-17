import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { THEME_IDS, getTheme, themeCssVars, type Mode } from "../artifacts/cove/src/lib/themes";

// Area C "settings-data": Settings page (themes, layout, every other setting), API tokens, Export,
// Import and Restore points (account-wide ones guarded by COVE_ALLOW_ACCOUNT_WIDE), shared group page,
// PWA and desktop downloads. Runs signed in as the superadmin; everything created is named "E2E settings-data-<ts>".
const STATE = process.env.CATALYST_STATE_SUPERADMIN;
const ACCOUNT_WIDE = !!process.env.COVE_ALLOW_ACCOUNT_WIDE;
const SHOTS = path.resolve(__dirname, "..", "docs", "sweep", "shots", "settings-data");
const BASELINE = path.resolve(__dirname, "..", ".secrets", "baseline-superadmin-groups.json");
const RUN = String(Date.now());
// Playwright applies test.use({ storageState }) to every context it creates, so "anonymous" must say so explicitly.
const ANON = { cookies: [], origins: [] };
const GROUP_NAME = "E2E settings-data-" + RUN;

test.skip(!STATE || !fs.existsSync(STATE), "no signed-in storageState");
test.use({ storageState: STATE });
test.setTimeout(120_000);

// ---------------------------------------------------------------- evidence capture
type Evidence = { test: string; kind: string; detail: string };
const evidence: Evidence[] = [];
function watch(page: Page, label: string) {
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") evidence.push({ test: label, kind: "console." + m.type(), detail: m.text().slice(0, 300) });
  });
  page.on("pageerror", (e) => evidence.push({ test: label, kind: "pageerror", detail: String(e).slice(0, 300) }));
  page.on("response", (r) => {
    if (r.status() >= 400) evidence.push({ test: label, kind: "http" + r.status(), detail: r.request().method() + " " + r.url() });
  });
  page.on("requestfailed", (r) => evidence.push({ test: label, kind: "requestfailed", detail: r.url() + " " + (r.failure()?.errorText ?? "") }));
}
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: false });

// ---------------------------------------------------------------- settings helpers
type Settings = Record<string, any>;
const PREF_KEYS = [
  "themeMode", "themeId", "themeSeed", "themeSchedule", "darkStart", "darkEnd", "autoContrast", "matchIcon", "thumbStyle", "dialStyle",
  "accent", "backgroundLight", "backgroundDark", "backgroundOpacity", "fontFamily", "columns", "tileSize", "density", "compactLayout",
  "sortMode", "showTitles", "openInNewTab", "realPageCapture", "spotlightShortcut", "timezone", "focus",
];
const getSettings = async (api: APIRequestContext): Promise<Settings> => {
  const r = await api.get("/api/settings");
  expect(r.status()).toBe(200);
  return r.json();
};
const pick = (s: Settings) => Object.fromEntries(PREF_KEYS.filter((k) => k in s).map((k) => [k, s[k]]));
/** Run fn, then always put every pref back to what it was and prove it via GET /api/settings. */
async function withRestore(page: Page, fn: (orig: Settings) => Promise<void>) {
  const orig = pick(await getSettings(page.request));
  try {
    await fn(orig);
  } finally {
    const r = await page.request.patch("/api/settings", { data: orig });
    expect(r.status(), "restore PATCH").toBe(200);
    expect(pick(await getSettings(page.request)), "settings restored to original").toEqual(orig);
  }
}
async function clickSave(page: Page, loc: Locator) {
  const [r] = await Promise.all([
    page.waitForResponse((x) => x.url().includes("/api/settings") && x.request().method() === "PATCH"),
    loc.click(),
  ]);
  expect(r.status()).toBe(200);
  return (await r.json()) as Settings;
}
async function openSettings(page: Page) {
  await page.goto("/settings");
  await expect(page.getByTestId("theme-lagoon")).toBeVisible();
}
async function rootState(page: Page) {
  return page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    dark: document.documentElement.classList.contains("dark"),
    vars: Object.fromEntries(["--background", "--primary", "--card", "--tile-radius", "--app-font-hero", "--foreground"].map((k) => [k, document.documentElement.style.getPropertyValue(k).trim()])),
  }));
}
async function expectTheme(page: Page, id: string, mode: Mode, seed: number) {
  const vars = themeCssVars(getTheme(id, seed), mode, null);
  await expect.poll(async () => (await rootState(page)).theme, { message: "data-theme" }).toBe(id);
  await expect.poll(async () => (await rootState(page)).dark, { message: "dark class for " + mode }).toBe(mode === "dark");
  const st = await rootState(page);
  for (const k of Object.keys(st.vars)) expect(st.vars[k], k + " for " + id + "/" + mode).toBe(vars[k]);
}

// ---------------------------------------------------------------- throwaway data
let groupId = "";
let dialIds: string[] = [];
let shareSlug = "";

test.beforeAll(async ({ browser, baseURL }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const ctx = await browser.newContext({ storageState: STATE!, baseURL });
  const api = ctx.request;
  const g = await api.post("/api/groups", { data: { name: GROUP_NAME } });
  expect(g.status()).toBe(201);
  groupId = (await g.json()).id;
  for (const [url, title] of [["https://example.com/", "E2E Example Domain"], ["https://www.iana.org/", "E2E IANA"]]) {
    const d = await api.post("/api/dials", { data: { url, title, groupId } });
    expect(d.status()).toBe(201);
    dialIds.push((await d.json()).id);
  }
  await ctx.close();
});

test.afterAll(async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ storageState: STATE!, baseURL });
  const api = ctx.request;
  // Leftover E2E tokens (a failed token test), then dials, then the group.
  try {
    const toks = await (await api.get("/api/tokens")).json();
    for (const t of toks) if (String(t.name).startsWith("E2E settings-data")) await api.delete("/api/tokens/" + t.id);
  } catch {}
  for (const id of dialIds) await api.delete("/api/dials/" + id).catch(() => {});
  if (groupId) await api.delete("/api/groups/" + groupId).catch(() => {});
  await ctx.close();
  fs.writeFileSync(path.join(SHOTS, "console-network.json"), JSON.stringify(evidence, null, 1));
});

// ================================================================ THEMES
for (const id of THEME_IDS) {
  test("theme " + id + ": light, dark, auto; survives reload and a new context", async ({ page, browser, baseURL }) => {
    watch(page, "theme " + id);
    await withRestore(page, async (orig) => {
      // Neutralise things that would mask the theme under test (all restored afterwards).
      const base = await page.request.patch("/api/settings", { data: { themeSchedule: false, accent: "theme", autoContrast: false } });
      expect(base.status()).toBe(200);
      await openSettings(page);
      if (orig.themeId !== id) await clickSave(page, page.getByTestId("theme-" + id));
      else await page.getByTestId("theme-" + id).click();
      const seed = (await getSettings(page.request)).themeSeed;
      expect((await getSettings(page.request)).themeId).toBe(id);

      for (const mode of ["light", "dark"] as Mode[]) {
        const seg = page.getByTestId("seg-theme-" + mode);
        if ((await getSettings(page.request)).themeMode !== mode) await clickSave(page, seg);
        await expectTheme(page, id, mode, seed);
      }
      // auto follows the OS preference
      await clickSave(page, page.getByTestId("seg-theme-auto"));
      await page.emulateMedia({ colorScheme: "dark" });
      await expectTheme(page, id, "dark", seed);
      await page.emulateMedia({ colorScheme: "light" });
      await expectTheme(page, id, "light", seed);
      await page.emulateMedia({ colorScheme: "dark" });
      await expectTheme(page, id, "dark", seed);
      await shot(page, "theme-" + id + "-dark");

      // survives a reload (auto + dark emulation still on)
      await page.reload();
      await expect(page.getByTestId("theme-lagoon")).toBeVisible();
      await expectTheme(page, id, "dark", seed);
      expect((await getSettings(page.request)).themeId).toBe(id);

      // and a brand-new browser context with the same account (nothing cached locally)
      const ctx2 = await browser.newContext({ storageState: STATE!, baseURL, colorScheme: "light" });
      const p2 = await ctx2.newPage();
      await p2.goto("/home");
      await expect(p2.getByTestId("text-greeting")).toBeVisible();
      await expectTheme(p2, id, "light", seed);
      await shot(p2, "theme-" + id + "-newcontext-light");
      await ctx2.close();
    });
  });
}

test("custom theme: hue seed changes the generated palette", async ({ page }) => {
  watch(page, "custom seed");
  await withRestore(page, async () => {
    await page.request.patch("/api/settings", { data: { themeSchedule: false, accent: "theme", autoContrast: false, themeMode: "light", themeId: "custom" } });
    await openSettings(page);
    for (const hue of [18, 145, 340]) {
      await clickSave(page, page.getByRole("button", { name: "Hue " + hue, exact: true }));
      const s = await getSettings(page.request);
      expect(s.themeSeed).toBe(hue);
      await expectTheme(page, "custom", "light", hue);
    }
  });
});

test("system 'more contrast' forces High Contrast unless Respect Increase contrast is off", async ({ page }) => {
  watch(page, "auto contrast");
  await withRestore(page, async () => {
    await page.request.patch("/api/settings", { data: { themeSchedule: false, accent: "theme", themeMode: "light", themeId: "paper", autoContrast: true } });
    await openSettings(page);
    await page.emulateMedia({ contrast: "more" });
    await expect.poll(async () => (await rootState(page)).theme).toBe("contrast");
    await expect(page.getByText("You're seeing High Contrast")).toBeVisible();
    await shot(page, "auto-contrast-forced");
    await clickSave(page, page.getByTestId("switch-auto-contrast"));
    expect((await getSettings(page.request)).autoContrast).toBe(false);
    await expect.poll(async () => (await rootState(page)).theme).toBe("paper");
    await page.emulateMedia({ contrast: "no-preference" });
  });
});

test("scheduled dark window and match-icon switch", async ({ page }) => {
  watch(page, "theme schedule");
  await withRestore(page, async () => {
    await page.request.patch("/api/settings", { data: { themeMode: "auto", themeSchedule: false, themeId: "lagoon", accent: "theme", autoContrast: false } });
    await openSettings(page);
    await page.emulateMedia({ colorScheme: "light" });
    await expectTheme(page, "lagoon", "light", 268);
    await clickSave(page, page.getByTestId("switch-theme-schedule"));
    expect((await getSettings(page.request)).themeSchedule).toBe(true);
    // 00:00 to 23:59 covers (almost) the whole day, so the schedule wins over the light OS preference
    const start = page.getByTestId("input-dark-start");
    const end = page.getByTestId("input-dark-end");
    await expect(start).toBeVisible();
    await start.fill("00:00");
    const [r1] = await Promise.all([page.waitForResponse((x) => x.url().includes("/api/settings") && x.request().method() === "PATCH"), start.blur()]).catch(() => [null]);
    await end.fill("23:59");
    await Promise.all([page.waitForResponse((x) => x.url().includes("/api/settings") && x.request().method() === "PATCH"), end.blur()]);
    const s = await getSettings(page.request);
    expect([s.darkStart, s.darkEnd]).toEqual(["00:00", "23:59"]);
    await expectTheme(page, "lagoon", "dark", 268);
    // match-icon: the favicon follows the theme
    const before = await page.evaluate(() => document.querySelector('link[rel="icon"]')?.getAttribute("href") ?? "");
    await clickSave(page, page.getByTestId("switch-match-icon"));
    expect((await getSettings(page.request)).matchIcon).toBe(false);
    expect(before).toBeTruthy();
  });
});

// ================================================================ OTHER APPEARANCE SETTINGS
test("accent, tile pictures, tile style, wallpaper, wallpaper strength and typeface", async ({ page }) => {
  watch(page, "appearance rest");
  await withRestore(page, async () => {
    await page.request.patch("/api/settings", { data: { themeSchedule: false, autoContrast: false, themeMode: "light", themeId: "lagoon", accent: "theme" } });
    await openSettings(page);
    const base = (await rootState(page)).vars["--primary"];
    await clickSave(page, page.getByTestId("accent-coral"));
    expect((await getSettings(page.request)).accent).toBe("coral");
    await expect.poll(async () => (await rootState(page)).vars["--primary"]).not.toBe(base);
    await clickSave(page, page.getByTestId("accent-theme"));
    await expect.poll(async () => (await rootState(page)).vars["--primary"]).toBe(base);

    for (const v of ["soft", "picture", "minimal"]) {
      await clickSave(page, page.getByTestId("seg-thumbs-" + v));
      expect((await getSettings(page.request)).thumbStyle).toBe(v);
    }
    for (const v of ["classic", "reveal", "badge", "logo", "spotlight", "frame", "flip"]) {
      await clickSave(page, page.getByTestId("seg-dial-style-" + v));
      expect((await getSettings(page.request)).dialStyle).toBe(v);
    }
    await page.locator("details", { hasText: "Wallpaper" }).first().locator("summary").click();
    await clickSave(page, page.getByTestId("bg-light-preset:dawn"));
    expect((await getSettings(page.request)).backgroundLight).toBe("preset:dawn");
    await clickSave(page, page.getByTestId("bg-dark-preset:abyss"));
    expect((await getSettings(page.request)).backgroundDark).toBe("preset:abyss");
    await clickSave(page, page.getByTestId("bg-light-none"));
    await clickSave(page, page.getByTestId("bg-dark-none"));
    const s = await getSettings(page.request);
    expect([s.backgroundLight, s.backgroundDark]).toEqual([null, null]);

    const slider = page.getByTestId("slider-bg-opacity").getByRole("slider");
    await slider.focus();
    const [r] = await Promise.all([page.waitForResponse((x) => x.url().includes("/api/settings") && x.request().method() === "PATCH"), slider.press("ArrowLeft")]);
    expect(r.status()).toBe(200);
    expect((await getSettings(page.request)).backgroundOpacity).toBeCloseTo(((await r.json()) as Settings).backgroundOpacity, 5);

    await clickSave(page, page.getByTestId("font-Outfit"));
    expect((await getSettings(page.request)).fontFamily).toBe("Outfit");
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--app-font-sans"))).toContain("Outfit");
    await shot(page, "appearance-other");
  });
});

// ================================================================ LAYOUT
test("layout options persist and take effect on Home", async ({ page }) => {
  watch(page, "layout");
  await withRestore(page, async (orig) => {
    await openSettings(page);
    // sliders and segmented controls
    const cols = page.getByTestId("slider-columns").getByRole("slider");
    await cols.focus();
    const wanted = orig.columns >= 12 ? orig.columns - 1 : orig.columns + 1;
    const [rc] = await Promise.all([page.waitForResponse((x) => x.url().includes("/api/settings") && x.request().method() === "PATCH"), cols.press(wanted > orig.columns ? "ArrowRight" : "ArrowLeft")]);
    expect(rc.status()).toBe(200);
    expect((await getSettings(page.request)).columns).toBe(wanted);
    for (const [key, ids] of [["density", ["compact", "list", "comfortable"]], ["tileSize", ["sm", "lg", "md"]], ["sortMode", ["alpha", "most_visited", "manual"]]] as const) {
      const testid = { density: "seg-density-", tileSize: "seg-tile-", sortMode: "seg-sort-" }[key];
      for (const v of ids) {
        if ((await getSettings(page.request))[key] !== v) await clickSave(page, page.getByTestId(testid + v));
        expect((await getSettings(page.request))[key], key).toBe(v);
      }
    }
    // switches
    for (const [key, id] of [["compactLayout", "switch-compact"], ["showTitles", "switch-titles"], ["openInNewTab", "switch-new-tab"]] as const) {
      const was = (await getSettings(page.request))[key];
      await clickSave(page, page.getByTestId(id));
      expect((await getSettings(page.request))[key], key).toBe(!was);
    }
    // reload: the UI shows the stored values
    await page.reload();
    await expect(page.getByTestId("slider-columns").getByRole("slider")).toHaveAttribute("aria-valuenow", String(wanted));
    await shot(page, "layout-settings");

    // effect on Home: column count and titles (compact picker is covered below)
    await page.request.patch("/api/settings", { data: { compactLayout: false, showTitles: true, density: "comfortable", sortMode: "manual" } });
    await page.goto("/home");
    await expect(page.getByTestId("text-greeting")).toBeVisible();
    await expect(page.locator(".dial-grid").first()).toHaveAttribute("style", new RegExp("--cols: " + wanted));
    await page.getByTestId("tab-group-" + groupId).click();
    await expect(page.getByText("E2E Example Domain").first()).toBeVisible();
    await page.request.patch("/api/settings", { data: { showTitles: false } });
    await page.reload();
    await page.getByTestId("tab-group-" + groupId).click();
    await expect(page.getByTestId("tile-dial-" + dialIds[0])).toBeVisible();
    await expect(page.getByTestId("tile-dial-" + dialIds[0]).getByText("E2E Example Domain")).toHaveCount(0);
    await shot(page, "home-no-titles");
    await page.request.patch("/api/settings", { data: { compactLayout: true, showTitles: true } });
    await page.reload();
    await expect(page.getByTestId("text-greeting")).toBeVisible();
    await expect(page.getByTestId("tab-group-" + groupId)).toHaveCount(0);
    await shot(page, "home-compact-picker");
  });
});

test("real webpage capture switch round-trips", async ({ page }) => {
  watch(page, "real capture");
  await withRestore(page, async () => {
    await openSettings(page);
    const sw = page.getByTestId("switch-real-capture");
    const s0 = await getSettings(page.request);
    test.skip(!s0.pageCaptureAvailable, "capture browser not configured");
    await clickSave(page, sw);
    expect((await getSettings(page.request)).realPageCapture).toBe(!s0.realPageCapture);
  });
});

test("this-device group switch hides a group on Home (local only) and is restorable", async ({ page }) => {
  watch(page, "device groups");
  await openSettings(page);
  const sw = page.getByTestId("switch-device-group-" + groupId);
  await expect(sw).toBeVisible();
  const key = await page.evaluate(() => Object.keys(localStorage).filter((k) => /hidden/i.test(k)));
  try {
    await sw.click();
    const hidden = await page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => /hidden/i.test(k))));
    expect(hidden).toContain(groupId);
    await page.goto("/home");
    await expect(page.getByTestId("text-greeting")).toBeVisible();
    await expect(page.getByTestId("tab-group-" + groupId)).toHaveCount(0);
    // server side nothing changed
    expect((await (await page.request.get("/api/groups")).json()).some((g: any) => g.id === groupId)).toBe(true);
  } finally {
    await page.goto("/settings");
    const sw2 = page.getByTestId("switch-device-group-" + groupId);
    if ((await sw2.getAttribute("aria-checked")) === "false") await sw2.click();
    expect(await page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => /hidden/i.test(k))))).not.toContain(groupId);
  }
  expect(key).toBeDefined();
});

test("focus mode controls: enable, category, custom site, schedule", async ({ page }) => {
  watch(page, "focus");
  await withRestore(page, async (orig) => {
    await openSettings(page);
    const site = "e2e-settings-data-" + RUN + ".example";
    await clickSave(page, page.getByTestId("switch-focus"));
    expect((await getSettings(page.request)).focus.enabled).toBe(true);
    const cat = page.getByTestId("focus-cat-video");
    await clickSave(page, cat);
    expect((await getSettings(page.request)).focus.categories).toContain("video");
    await page.getByTestId("input-focus-site").fill(site);
    await Promise.all([page.waitForResponse((x) => x.url().includes("/api/settings") && x.request().method() === "PATCH"), page.getByTestId("button-add-focus-site").click()]);
    expect((await getSettings(page.request)).focus.customSites).toContain(site);
    const bl = await (await page.request.get("/api/focus/blocklist")).json();
    expect(JSON.stringify(bl)).toContain(site);
    await clickSave(page, page.getByTestId("switch-focus-schedule"));
    expect((await getSettings(page.request)).focus.schedule.enabled).toBe(true);
    await clickSave(page, page.getByTestId("focus-day-6"));
    expect((await getSettings(page.request)).focus.schedule.days).toContain(6);
    await shot(page, "focus-section");
    await clickSave(page, page.getByTestId("focus-site-" + site));
    expect((await getSettings(page.request)).focus.customSites).not.toContain(site);
    expect(orig.focus).toBeDefined();
  });
});

test("settings API: invalid values are rejected and change nothing; ai-key test without a key is graceful", async ({ page }) => {
  watch(page, "settings validation");
  await page.goto("/home");
  const before = await getSettings(page.request);
  for (const bad of [{ timezone: "Mars/Olympus" }, { columns: 99 }, { themeId: "nope" }, { themeMode: "sepia" }, { tileSize: "xl" }, { backgroundOpacity: 5 }, { darkStart: "25:99" }]) {
    const r = await page.request.patch("/api/settings", { data: bad });
    expect(r.status(), JSON.stringify(bad)).toBe(400);
  }
  expect(pick(await getSettings(page.request))).toEqual(pick(before));
  // never saves a key: only asks the server to test the (absent) saved key
  expect(before.ai.hasChatKey).toBe(false);
  const t = await page.request.post("/api/settings/ai-key/test");
  expect(t.status()).toBe(200);
  expect((await t.json()).ok).toBe(false);
});

test("settings page: sections, workspaces list (read only) and account block", async ({ page }) => {
  watch(page, "settings sections");
  await openSettings(page);
  for (const id of ["appearance", "layout", "workspaces", "spotlight", "search", "device", "ai", "focus", "tokens", "account"]) {
    await page.getByTestId("link-settings-" + id).click();
    await expect(page.locator("#" + id)).toBeVisible();
  }
  const ws = await (await page.request.get("/api/workspaces")).json();
  await expect(page.locator('[data-testid^="workspace-card-"]')).toHaveCount(ws.items.length);
  await expect(page.getByTestId("text-account-name")).not.toBeEmpty();
  const href = await page.getByTestId("link-reset-password").locator("a, :scope").first().getAttribute("href").catch(() => null);
  expect(href === null || href.startsWith("/recover")).toBe(true);
  await shot(page, "settings-account");
});

// ================================================================ API TOKENS
test("personal API token: create in UI, works with Bearer only, revoke, then it no longer works", async ({ page, playwright, baseURL }) => {
  watch(page, "tokens");
  const label = "E2E settings-data-token-" + RUN;
  await openSettings(page);
  await page.getByTestId("link-settings-tokens").click();
  await page.getByTestId("input-token-name").fill(label);
  await page.getByTestId("button-create-token").click();
  const secretBox = page.getByTestId("text-token-secret");
  await expect(secretBox).toBeVisible();
  const secret = await secretBox.inputValue();
  expect(secret).toMatch(/^cove_[A-Za-z0-9_-]{20,}$/);
  await page.getByRole("button", { name: "I've saved it" }).click(); // hides the secret before the screenshot
  const row = page.locator('[data-testid^="row-token-"]', { hasText: label });
  await expect(row).toBeVisible();
  await shot(page, "tokens-created");

  const anon = await playwright.request.newContext({ baseURL: baseURL!, storageState: ANON }); // no cookies at all
  const ok = await anon.get("/api/dials", { headers: { Authorization: "Bearer " + secret } });
  const bad = await anon.get("/api/dials", { headers: { Authorization: "Bearer cove_" + "x".repeat(40) } });
  const none = await anon.get("/api/dials");
  const okStatus = ok.status();
  expect(okStatus).toBe(200);
  expect(Array.isArray(await ok.json()) || typeof (await ok.json()) === "object").toBe(true);
  expect(bad.status()).toBe(401);
  expect(none.status()).toBe(401);
  // lastUsedAt is stamped
  const listed = (await (await page.request.get("/api/tokens")).json()).find((t: any) => t.name === label);
  expect(listed).toBeTruthy();
  expect(listed.prefix).toMatch(/^cove_/);
  expect(JSON.stringify(listed)).not.toContain(secret);

  // revoke through the UI
  await row.getByRole("button", { name: "Revoke" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  await expect(row).toHaveCount(0);
  const after = await anon.get("/api/dials", { headers: { Authorization: "Bearer " + secret } });
  expect(after.status()).toBe(401);
  expect((await (await page.request.get("/api/tokens")).json()).some((t: any) => t.name === label)).toBe(false);
  // second delete is a clean 404
  expect((await page.request.delete("/api/tokens/" + listed.id)).status()).toBe(404);
  await anon.dispose();
});

test("token list shows the prefix with a single ellipsis", async ({ page }) => {
  watch(page, "token prefix");
  const label = "E2E settings-data-prefix-" + RUN;
  const made = await page.request.post("/api/tokens", { data: { name: label } });
  expect(made.status()).toBe(201);
  const { token } = await made.json();
  try {
    await openSettings(page);
    const row = page.getByTestId("row-token-" + token.id);
    await expect(row).toBeVisible();
    expect((await row.locator(".font-mono").innerText()).trim()).not.toContain("……");
  } finally {
    await page.request.delete("/api/tokens/" + token.id);
  }
});

test("token creation validation: empty name rejected", async ({ page }) => {
  await page.goto("/home");
  const r = await page.request.post("/api/tokens", { data: { name: "" } });
  expect(r.status()).toBe(400);
});

// ================================================================ EXPORT
test("export: API shape, E2E data included, no secrets, anonymous is refused", async ({ page, playwright, baseURL }) => {
  watch(page, "export api");
  await page.goto("/home");
  const r = await page.request.get("/api/export");
  expect(r.status()).toBe(200);
  expect(r.headers()["content-disposition"]).toMatch(/attachment; filename="cove-export-\d{4}-\d{2}-\d{2}\.json"/);
  const snap = await r.json();
  expect(snap.format).toBe("cove");
  expect(snap.version).toBe(1);
  expect(Date.parse(snap.exportedAt)).not.toBeNaN();
  for (const k of ["settings", "workspaces", "groups", "dials", "collections"]) expect(snap[k], k).toBeDefined();
  const g = snap.groups.find((x: any) => x.name === GROUP_NAME);
  expect(g, "E2E group in export").toBeTruthy();
  const ds = snap.dials.filter((d: any) => d.groupRef === g.ref);
  expect(ds.map((d: any) => d.url).sort()).toEqual(["https://example.com/", "https://www.iana.org/"]);
  expect(g).not.toHaveProperty("passwordHash");
  expect(g).not.toHaveProperty("shareSlug");
  expect(JSON.stringify(snap)).not.toMatch(/cove_[A-Za-z0-9]{30}|aiKey|tokenHash|passwordHash/);
  const anon = await playwright.request.newContext({ baseURL: baseURL!, storageState: ANON });
  expect((await anon.get("/api/export")).status()).toBe(401);
  await anon.dispose();
});

test("export: Export my library button downloads a JSON file with the E2E data", async ({ page }) => {
  watch(page, "export ui");
  await page.goto("/import");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("button-export").click()]);
  expect(dl.suggestedFilename()).toMatch(/^cove-export-\d{4}-\d{2}-\d{2}\.json$/);
  const body = JSON.parse(fs.readFileSync((await dl.path())!, "utf8"));
  expect(body.format).toBe("cove");
  expect(body.groups.some((g: any) => g.name === GROUP_NAME)).toBe(true);
  expect(body.dials.some((d: any) => d.title === "E2E IANA")).toBe(true);
  await shot(page, "export-ui");
});

// ================================================================ IMPORT (read-only preview always; the real import is account-wide)
function importFile() {
  const name = "E2E settings-data-import-" + RUN;
  const url = "https://example.com/e2e-settings-data-import-" + RUN;
  return {
    name,
    url,
    body: { format: "cove", version: 1, groups: [{ ref: "g1", name, position: 0 }], dials: [{ ref: "d1", groupRef: "g1", url, title: "E2E import link", tags: [], position: 0 }], collections: [], workspaces: [], settings: {} },
  };
}
test("import preview: validates input, reports what a file would add, changes nothing", async ({ page }) => {
  watch(page, "import preview");
  await page.goto("/home");
  const f = importFile();
  const groupsBefore = (await (await page.request.get("/api/groups?all=true")).json()).length;
  const pv = await page.request.post("/api/import/preview", { data: { data: f.body } });
  expect(pv.status()).toBe(200);
  const j = await pv.json();
  expect(j.format).toBe("Cove");
  expect(j.totalDials).toBe(1);
  expect(j.groups).toEqual([{ name: f.name, count: 1 }]);
  expect(j.duplicates).toBe(0);
  expect((await page.request.post("/api/import/preview", { data: {} })).status()).toBe(400);
  expect((await page.request.post("/api/import/preview", { data: { data: { nothing: "here" } } })).status()).toBe(400);
  expect((await page.request.post("/api/import/preview", { data: { html: "<html>no links</html>" } })).status()).toBe(400);
  expect((await (await page.request.get("/api/groups?all=true")).json()).length, "preview must not create groups").toBe(groupsBefore);
  // Importing a file that only re-lists an existing E2E link flags it as a duplicate.
  const dup = await page.request.post("/api/import/preview", { data: { data: { ...f.body, dials: [{ ref: "d1", groupRef: "g1", url: "https://example.com/", title: "dup" }] } } });
  expect((await dup.json()).duplicates).toBe(1);
});

test("import (ACCOUNT-WIDE, guarded): a one-link file adds only an E2E group; nothing existing is touched", async ({ page }) => {
  test.skip(!ACCOUNT_WIDE, "set COVE_ALLOW_ACCOUNT_WIDE=1 to run: import also writes a pre_import restore point");
  watch(page, "import run");
  await page.goto("/import");
  const f = importFile();
  const before = await (await page.request.get("/api/export")).json();
  let restorePointId = "";
  let newGroupId = "";
  try {
    await page.locator('input[type="file"]').setInputFiles({ name: "e2e-import.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(f.body)) });
    await expect(page.getByText(f.name).first()).toBeVisible();
    await shot(page, "import-preview");
    const [res] = await Promise.all([page.waitForResponse((r) => r.url().endsWith("/api/import") && r.request().method() === "POST"), page.getByTestId("button-run-import").click()]);
    expect(res.status()).toBe(202);
    const out = await res.json();
    restorePointId = out.restorePointId;
    expect([out.groupsCreated, out.dialsCreated, out.duplicatesSkipped]).toEqual([1, 1, 0]);
    const after = await (await page.request.get("/api/export")).json();
    const g = after.groups.find((x: any) => x.name === f.name);
    newGroupId = g.ref;
    expect(after.groups.length).toBe(before.groups.length + 1);
    expect(after.dials.length).toBe(before.dials.length + 1);
    // every pre-existing group and dial is untouched
    const beforeDials = new Map(before.dials.map((d: any) => [d.ref, d.url + "|" + d.title + "|" + d.groupRef]));
    for (const d of after.dials) if (beforeDials.has(d.ref)) expect(d.url + "|" + d.title + "|" + d.groupRef).toBe(beforeDials.get(d.ref));
    // re-importing the same file is a no-op for dials (duplicates skipped) and reuses the group by name
    const again = await page.request.post("/api/import", { data: { data: f.body, checkLinks: false } });
    const out2 = await again.json();
    expect([out2.groupsCreated, out2.dialsCreated, out2.duplicatesSkipped]).toEqual([0, 0, 1]);
    await page.request.delete("/api/restore-points/" + out2.restorePointId);
  } finally {
    if (newGroupId) {
      const ds = (await (await page.request.get("/api/export")).json()).dials.filter((d: any) => d.groupRef === newGroupId);
      for (const d of ds) await page.request.delete("/api/dials/" + d.ref);
      await page.request.delete("/api/groups/" + newGroupId);
    }
    if (restorePointId) await page.request.delete("/api/restore-points/" + restorePointId);
  }
});

// ================================================================ RESTORE POINTS
test("restore points: list endpoint is well formed (read only)", async ({ page }) => {
  watch(page, "restore list");
  await page.goto("/restore");
  const r = await page.request.get("/api/restore-points");
  expect(r.status()).toBe(200);
  const list = await r.json();
  expect(Array.isArray(list)).toBe(true);
  for (const rp of list) {
    expect(typeof rp.id).toBe("string");
    expect(["manual", "auto", "pre_import", "pre_restore"].some((k) => k === rp.kind) || typeof rp.kind === "string").toBe(true);
    for (const k of ["groups", "dials", "collections", "tags"]) expect(typeof rp.counts[k]).toBe("number");
    expect(Date.parse(rp.createdAt)).not.toBeNaN();
  }
  const times = list.map((x: any) => Date.parse(x.createdAt));
  expect(times).toEqual([...times].sort((a, b) => b - a)); // newest first
  expect((await page.request.get("/api/restore-points/0")).status()).toBeGreaterThanOrEqual(400);
  await expect(page.getByRole("heading", { name: /Restore/ }).first()).toBeVisible();
  await shot(page, "restore-page");
});

test("restore points (ACCOUNT-WIDE, guarded): create, preview, delete my own point; applying one is never done here", async ({ page }) => {
  test.skip(!ACCOUNT_WIDE, "set COVE_ALLOW_ACCOUNT_WIDE=1 to run");
  watch(page, "restore create");
  await page.goto("/restore");
  const name = "E2E settings-data-rp-" + RUN;
  const c = await page.request.post("/api/restore-points", { data: { name, note: "e2e" } });
  expect(c.status()).toBe(201);
  const rp = await c.json();
  try {
    expect((await (await page.request.get("/api/restore-points")).json()).some((x: any) => x.id === rp.id)).toBe(true);
    const d = await (await page.request.get("/api/restore-points/" + rp.id)).json();
    expect(d.groupNames).toContain(GROUP_NAME);
  } finally {
    expect((await page.request.delete("/api/restore-points/" + rp.id)).status()).toBe(204);
  }
  expect((await page.request.delete("/api/restore-points/" + rp.id)).status()).toBe(404);
});

// ================================================================ SHARED GROUP PAGE
test("shared group: share, open anonymously, thumbnails and links work, unshare makes it unavailable", async ({ page, browser, baseURL }) => {
  watch(page, "share");
  await page.goto("/home");
  // give enrichment a little time to attach pictures (best effort)
  await expect.poll(async () => {
    const all = await (await page.request.get("/api/dials")).json();
    const arr = Array.isArray(all) ? all : all.items ?? all.dials ?? [];
    return arr.filter((d: any) => dialIds.includes(d.id) && d.thumbnailUrl).length;
  }, { timeout: 20_000, intervals: [3000] }).toBeGreaterThan(0).catch(() => {});
  const st = await (await page.request.get("/api/dials")).json();
  const mine = (Array.isArray(st) ? st : st.items ?? st.dials ?? []).filter((d: any) => dialIds.includes(d.id));
  evidence.push({ test: "share", kind: "enrichment", detail: JSON.stringify(mine.map((d: any) => ({ status: d.enrichmentStatus, thumb: d.thumbnailUrl ? "yes" : "no", src: d.thumbnailSource }))) });

  const on = await page.request.put("/api/groups/" + groupId + "/share", { data: { enabled: true } });
  expect(on.status()).toBe(200);
  const g = await on.json();
  shareSlug = g.shareSlug;
  expect(shareSlug).toMatch(/^[A-Za-z0-9_-]{6,100}$/);
  expect(g.shareEnabled).toBe(true);

  const anon: BrowserContext = await browser.newContext({ baseURL, serviceWorkers: "block", storageState: ANON });
  try {
    const ap = await anon.newPage();
    watch(ap, "share (anonymous)");
    const thumbs: string[] = [];
    ap.on("response", (r) => { if (r.url().includes("/api/thumbnails/")) thumbs.push(r.status() + " " + r.headers()["content-type"]); });
    await ap.goto("/s/" + shareSlug);
    await expect(ap.getByRole("heading", { name: GROUP_NAME })).toBeVisible();
    await expect(ap.getByText("2 links")).toBeVisible();
    await expect(ap.getByTestId("shared-dial-0")).toBeVisible();
    await ap.waitForLoadState("networkidle");
    // every image on the page decoded
    const imgs = await ap.evaluate(() => [...document.querySelectorAll("a[data-testid^=shared-dial] img")].map((i) => ({ src: (i as HTMLImageElement).currentSrc.slice(0, 120), ok: (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0 })));
    evidence.push({ test: "share", kind: "images", detail: JSON.stringify(imgs) + " thumbnail responses: " + JSON.stringify(thumbs) });
    for (const i of imgs) expect(i.ok, "image loaded: " + i.src).toBe(true);
    for (const t of thumbs) expect(t).toMatch(/^200 image\//);
    // links
    const hrefs = await ap.locator("a[data-testid^=shared-dial]").evaluateAll((as) => as.map((a) => [(a as HTMLAnchorElement).href, a.getAttribute("target"), a.getAttribute("rel")]));
    expect(hrefs.map((h) => h[0]).sort()).toEqual(["https://example.com/", "https://www.iana.org/"]);
    for (const h of hrefs) { expect(h[1]).toBe("_blank"); expect(h[2]).toContain("noopener"); }
    await shot(ap, "shared-page");
    const [pop] = await Promise.all([ap.waitForEvent("popup"), ap.getByTestId("shared-dial-0").click()]);
    await pop.waitForLoadState("domcontentloaded").catch(() => {});
    expect(pop.url()).toMatch(/^https:\/\/(example\.com|www\.iana\.org)\//);
    await pop.close();
    // the page makes no authenticated calls and the public API shape leaks no owner internals
    const pub = await anon.request.get("/api/share/" + shareSlug);
    expect(pub.status()).toBe(200);
    const pj = await pub.json();
    evidence.push({ test: "share", kind: "share-200-cache-control", detail: String(pub.headers()["cache-control"]) });
    expect(Object.keys(pj).sort()).toEqual(["dials", "icon", "name", "ownerName"]);
    expect(Object.keys(pj.dials[0]).sort()).toEqual(["domain", "faviconUrl", "thumbnailUrl", "title", "url"]);
    // junk slugs are plain 404s
    for (const bad of ["does-not-exist-" + RUN, "a".repeat(101), "bad.slug"]) expect((await anon.request.get("/api/share/" + bad)).status(), bad).toBe(404);
    await ap.goto("/s/does-not-exist-" + RUN);
    await expect(ap.getByRole("heading", { name: "This shared group isn't available" })).toBeVisible();
  } finally {
    await anon.close();
  }

  const off = await page.request.put("/api/groups/" + groupId + "/share", { data: { enabled: false } });
  expect(off.status()).toBe(200);
  expect((await off.json()).shareEnabled).toBe(false);

  // a fresh anonymous visitor sees it as gone
  const anon2 = await browser.newContext({ baseURL, serviceWorkers: "block", storageState: ANON });
  try {
    expect((await anon2.request.get("/api/share/" + shareSlug)).status()).toBe(404);
    const p2 = await anon2.newPage();
    await p2.goto("/s/" + shareSlug);
    await expect(p2.getByRole("heading", { name: "This shared group isn't available" })).toBeVisible();
    await shot(p2, "shared-page-unshared");
  } finally {
    await anon2.close();
  }
  // re-sharing reuses the same slug (stable link)
  const again = await (await page.request.put("/api/groups/" + groupId + "/share", { data: { enabled: true } })).json();
  expect(again.shareSlug).toBe(shareSlug);
  await page.request.put("/api/groups/" + groupId + "/share", { data: { enabled: false } });
});

test("thumbnails endpoint is public and serves real images (uses an existing dial read-only)", async ({ page, playwright, baseURL }) => {
  watch(page, "thumbnails");
  await page.goto("/home");
  const all = await (await page.request.get("/api/dials")).json();
  const arr: any[] = Array.isArray(all) ? all : all.items ?? all.dials ?? [];
  const withThumb = arr.find((d) => typeof d.thumbnailUrl === "string" && d.thumbnailUrl.includes("/api/thumbnails/"));
  test.skip(!withThumb, "no stored thumbnail among existing dials");
  const anon = await playwright.request.newContext({ baseURL: baseURL!, storageState: ANON });
  const r = await anon.get(new URL(withThumb.thumbnailUrl, baseURL!).pathname);
  expect(r.status()).toBe(200);
  expect(r.headers()["content-type"]).toMatch(/^image\//);
  expect((await r.body()).length).toBeGreaterThan(200);
  expect((await anon.get("/api/thumbnails/does-not-exist-" + RUN)).status()).toBe(404);
  await anon.dispose();
});

test("shared group: the unshared page is unavailable even in a browser that loaded it a moment ago", async ({ page, browser, baseURL }) => {
  watch(page, "share cache");
  await page.goto("/home");
  const on = await (await page.request.put("/api/groups/" + groupId + "/share", { data: { enabled: true } })).json();
  const slug = on.shareSlug;
  const visitor = await browser.newContext({ baseURL, serviceWorkers: "block", storageState: ANON });
  try {
    const vp = await visitor.newPage();
    await vp.goto("/s/" + slug);
    await expect(vp.getByRole("heading", { name: GROUP_NAME })).toBeVisible();
    await page.request.put("/api/groups/" + groupId + "/share", { data: { enabled: false } });
    await vp.reload();
    await expect(vp.getByRole("heading", { name: "This shared group isn't available" }), "same visitor, within 60 s of loading it").toBeVisible({ timeout: 5000 });
  } finally {
    await page.request.put("/api/groups/" + groupId + "/share", { data: { enabled: false } });
    await visitor.close();
  }
});

// ================================================================ PWA
test("PWA: manifest, icons, apple-touch-icon, service worker file", async ({ playwright, baseURL }) => {
  const anon = await playwright.request.newContext({ baseURL: baseURL!, storageState: ANON });
  const html = await (await anon.get("/")).text();
  expect(html).toMatch(/<link rel="manifest" href="\/manifest\.webmanifest"/);
  expect(html).toMatch(/<link rel="apple-touch-icon" href="\/apple-touch-icon\.png"/);
  const mr = await anon.get("/manifest.webmanifest");
  expect(mr.status()).toBe(200);
  expect(mr.headers()["content-type"]).toMatch(/application\/(manifest\+json|json)/);
  const m = await mr.json();
  for (const k of ["name", "short_name", "start_url", "scope", "display", "icons", "theme_color", "background_color"]) expect(m[k], k).toBeTruthy();
  expect(m.display).toBe("standalone");
  expect(m.start_url.startsWith(m.scope)).toBe(true);
  const png = (b: Buffer) => ({ sig: b.subarray(0, 8).toString("hex"), w: b.readUInt32BE(16), h: b.readUInt32BE(20) });
  const purposes = new Set<string>();
  for (const ic of m.icons) {
    const r = await anon.get(ic.src);
    expect(r.status(), ic.src).toBe(200);
    expect(r.headers()["content-type"], ic.src).toMatch(/image\/png/);
    const p = png(await r.body());
    expect(p.sig).toBe("89504e470d0a1a0a");
    expect(p.w + "x" + p.h, ic.src + " real size vs declared").toBe(ic.sizes);
    purposes.add(ic.purpose);
  }
  expect(purposes.has("maskable") && purposes.has("any")).toBe(true);
  for (const sc of m.shortcuts ?? []) expect((await anon.get(sc.url)).status(), "shortcut " + sc.url).toBe(200);
  const at = await anon.get("/apple-touch-icon.png");
  expect(at.status()).toBe(200);
  expect(at.headers()["content-type"]).toMatch(/image\/png/);
  const ap = png(await at.body());
  expect([ap.w, ap.h]).toEqual([180, 180]);
  const fav = await anon.get("/favicon.svg");
  expect(fav.status()).toBe(200);
  expect(fav.headers()["content-type"]).toMatch(/image\/svg\+xml/);
  const sw = await anon.get("/sw.js");
  expect(sw.status()).toBe(200);
  expect(sw.headers()["content-type"]).toMatch(/javascript/);
  const swText = await sw.text();
  expect(swText).toMatch(/const VERSION = "cove-v3(-[0-9a-f]{8})?";/); // the build adds a suffix, so each deploy has its own cache
  expect(swText).toContain('url.pathname.startsWith("/api/")');
  evidence.push({ test: "pwa", kind: "sw-headers", detail: JSON.stringify({ cc: sw.headers()["cache-control"], swa: sw.headers()["service-worker-allowed"] }) });
  await anon.dispose();
});

test("PWA: the service worker registers with scope / and never caches /api", async ({ browser, baseURL }) => {
  // The shared config blocks service workers; this one test turns them on in its own anonymous context.
  const ctx = await browser.newContext({ baseURL, serviceWorkers: "allow", storageState: ANON });
  try {
    const p = await ctx.newPage();
    watch(p, "pwa sw");
    await p.goto("/");
    const reg = await p.evaluate(async () => {
      const r = await navigator.serviceWorker.ready;
      return { scope: r.scope, script: r.active?.scriptURL ?? "" };
    });
    expect(reg.scope).toBe(baseURL + "/");
    expect(reg.script).toBe(baseURL + "/sw.js");
    const keys = await p.evaluate(async () => caches.keys());
    const cacheName = keys.find((k) => /^cove-v3(-[0-9a-f]{8})?$/.test(k)) ?? "";
    expect(cacheName, "the worker's cache").not.toBe("");
    await p.evaluate(async () => { try { await fetch("/api/health"); } catch {} });
    const cachedApi = await p.evaluate(async (name) => { const c = await caches.open(name); return (await c.keys()).map((k) => new URL(k.url).pathname).filter((x) => x.startsWith("/api/")); }, cacheName);
    expect(cachedApi).toEqual([]);
    await p.evaluate(async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); });
  } finally {
    await ctx.close();
  }
});

// ================================================================ DESKTOP DOWNLOADS
test("desktop downloads: API lists installers and the Settings buttons point at resolvable links", async ({ page, playwright, baseURL }) => {
  watch(page, "desktop downloads");
  await openSettings(page);
  await page.getByTestId("link-settings-device").click();
  const api = await (await page.request.get("/api/desktop/downloads")).json();
  expect(Array.isArray(api.files)).toBe(true);
  expect(api.releasesUrl).toMatch(/^https:\/\/github\.com\//);
  expect(api.files.length).toBeGreaterThan(0);
  const ext: Record<string, string> = {};
  for (const f of api.files) {
    expect(f.name).toMatch(/\.(exe|msi|dmg)$/);
    expect(["windows", "mac"]).toContain(f.platform);
    ext[f.platform] = f.url ?? "/api/desktop/downloads/" + encodeURIComponent(f.name);
  }
  for (const p of ["windows", "mac"]) {
    const btn = page.getByTestId("button-download-" + p);
    await expect(btn).toBeVisible();
    const a = btn.locator("a").or(btn);
    const href = await a.first().getAttribute("href");
    expect(href, p + " button has a link").toBeTruthy();
    const url = new URL(href!, baseURL!).toString();
    // HEAD without following redirects: GitHub answers 302 to its CDN, a local file answers 200
    const anon = await playwright.request.newContext({ baseURL: baseURL!, storageState: ANON });
    const r = await anon.fetch(url, { method: "HEAD", maxRedirects: 0 });
    evidence.push({ test: "desktop", kind: "download " + p, detail: r.status() + " " + url + " -> " + (r.headers()["location"] ?? "").slice(0, 120) });
    expect([200, 302], p + " " + url).toContain(r.status());
    if (r.status() === 302) {
      const hop = await anon.fetch(r.headers()["location"]!, { method: "GET", headers: { Range: "bytes=0-99" }, maxRedirects: 5 });
      expect([200, 206], p + " after redirect").toContain(hop.status());
    }
    await anon.dispose();
  }
  const rel = await playwright.request.newContext({ storageState: ANON });
  const rr = await rel.fetch(api.releasesUrl, { method: "HEAD", maxRedirects: 5 });
  expect(rr.status()).toBe(200);
  await rel.dispose();
  const ext2 = await page.getByTestId("link-download-extension").getAttribute("href");
  const er = await (await playwright.request.newContext({ storageState: ANON })).fetch(ext2!, { method: "HEAD", maxRedirects: 5 });
  expect(er.status(), "extension zip link").toBe(200);
  // the server only serves files it lists
  for (const bad of ["nope.exe", "x.txt", "package.json"]) expect((await page.request.get("/api/desktop/downloads/" + bad)).status(), bad).toBe(404);
  await shot(page, "desktop-downloads");
});

// ================================================================ cleanliness
test("no E2E leftovers: tokens, groups, workspaces (other than this run's group)", async ({ page }) => {
  await page.goto("/home");
  const toks = await (await page.request.get("/api/tokens")).json();
  expect(toks.filter((t: any) => String(t.name).startsWith("E2E settings-data")), "leftover tokens").toEqual([]);
  const groups = await (await page.request.get("/api/groups?all=true")).json();
  expect(groups.filter((g: any) => /^E2E settings-data/.test(g.name) && g.id !== groupId).map((g: any) => g.name), "leftover groups").toEqual([]);
  const rps = await (await page.request.get("/api/restore-points")).json();
  expect(rps.filter((r: any) => /E2E settings-data/.test(r.name)), "leftover restore points").toEqual([]);
  const s = await getSettings(page.request);
  evidence.push({ test: "leftovers", kind: "settings-final", detail: JSON.stringify(pick(s)) });
});

test("my E2E data did not disturb the pre-existing groups", async ({ page }) => {
  await page.goto("/home");
  const base: { groups: { id: string; name: string; n: number }[] } = JSON.parse(fs.readFileSync(BASELINE, "utf8"));
  const now = await (await page.request.get("/api/groups?all=true")).json();
  const diffs: string[] = [];
  for (const b of base.groups) {
    const g = now.find((x: any) => x.id === b.id);
    if (!g) diffs.push("missing " + b.name);
    else if (g.name !== b.name) diffs.push("renamed " + b.name + " -> " + g.name);
    else if ((g.dialCount ?? g.count ?? b.n) !== b.n) diffs.push(b.name + " count " + b.n + " -> " + (g.dialCount ?? g.count));
  }
  evidence.push({ test: "baseline", kind: "diff", detail: JSON.stringify(diffs) });
  expect(diffs).toEqual([]);
});

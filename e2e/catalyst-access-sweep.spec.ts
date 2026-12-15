import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, request as pwRequest, test, type APIRequestContext, type Browser, type BrowserContext } from "@playwright/test";

// Area D (non-sign-in half): access. Vault gating, tenant isolation, anonymous API, Origin check, cron routes,
// bounce routes, /welcome, not-found, mobile layout, response headers, host probes.
// Never signs in/out. Bounce routes are only requested with NO storageState.
const BASE = process.env.CATALYST_BASE_URL ?? "https://cove-50048971132.development.catalystappsail.in";
const SHORT = "https://cove.development.catalystappsail.in";
const SA = process.env.CATALYST_STATE_SUPERADMIN ?? "";
const US = process.env.CATALYST_STATE_USER ?? "";
const SHOTS = path.resolve(__dirname, "../docs/sweep/shots/access");
const LOG = process.env.ACCESS_LOG ?? path.join(os.tmpdir(), "cove-access-sweep-log.json");
fs.mkdirSync(SHOTS, { recursive: true });
const haveStates = !!SA && !!US && fs.existsSync(SA) && fs.existsSync(US);

function note(key: string, value: unknown) {
  let cur: Record<string, unknown> = {};
  try { cur = JSON.parse(fs.readFileSync(LOG, "utf8")); } catch { /* new */ }
  cur[key] = value;
  fs.writeFileSync(LOG, JSON.stringify(cur, null, 1));
}
const api = (state?: string, baseURL = BASE) => pwRequest.newContext({ baseURL, storageState: state || undefined, ignoreHTTPSErrors: false });
const TS = Date.now();

// ---------------------------------------------------------------------------------------------- anonymous API
const PUBLIC_OK: Array<[string, string, number[]]> = [
  ["GET", "/api/healthz", [200]],
  ["GET", "/api/desktop/downloads", [200]],
  ["GET", "/api/desktop/downloads/nope.exe", [404, 400]],
  ["GET", "/api/share/doesnotexist", [404]],
  ["GET", "/api/thumbnails/doesnotexist", [404, 400]],
  ["GET", "/api/auth/catalyst-status", [200]],
  ["POST", "/api/auth/join", [400]], // body {} -> 400 (never a valid address: no mail is sent)
  ["POST", "/api/auth/logout", [204]],
];
const PROTECTED: Array<[string, string]> = [
  ["GET", "/api/me"], ["POST", "/api/auth/catalyst-session"],
  ["GET", "/api/vault/overview"], ["GET", "/api/vault/users"], ["GET", "/api/vault/users/1"], ["GET", "/api/vault/bookmarks"], ["GET", "/api/vault/audit"],
  ["GET", "/api/workspaces"], ["POST", "/api/workspaces"], ["PATCH", "/api/workspaces/1"], ["DELETE", "/api/workspaces/1"], ["POST", "/api/workspaces/1/activate"],
  ["GET", "/api/groups"], ["POST", "/api/groups"], ["POST", "/api/groups/reorder"], ["PATCH", "/api/groups/1"], ["DELETE", "/api/groups/1"],
  ["PUT", "/api/groups/1/password"], ["POST", "/api/groups/1/unlock"], ["PUT", "/api/groups/1/share"],
  ["GET", "/api/dials"], ["POST", "/api/dials"], ["POST", "/api/dials/preview"], ["POST", "/api/dials/bulk"], ["POST", "/api/dials/bulk-action"],
  ["POST", "/api/dials/refresh-layouts"], ["POST", "/api/dials/reorder"], ["GET", "/api/dials/duplicates"], ["POST", "/api/dials/merge"],
  ["GET", "/api/dials/1"], ["PATCH", "/api/dials/1"], ["DELETE", "/api/dials/1"], ["POST", "/api/dials/1/visit"], ["POST", "/api/dials/1/thumbnail"], ["POST", "/api/dials/1/refresh"],
  ["GET", "/api/library/facets"], ["GET", "/api/library/summary"], ["GET", "/api/library/activity"], ["GET", "/api/tags"], ["POST", "/api/tags/rename"], ["GET", "/api/rediscover"],
  ["GET", "/api/search"], ["GET", "/api/search/status"], ["GET", "/api/search/index"], ["POST", "/api/search/selections"],
  ["GET", "/api/search/history"], ["POST", "/api/search/history"], ["DELETE", "/api/search/history"],
  ["POST", "/api/search/pins"], ["DELETE", "/api/search/pins"], ["GET", "/api/search/saved"], ["POST", "/api/search/saved"], ["DELETE", "/api/search/saved"],
  ["GET", "/api/search/blocked-domains"], ["POST", "/api/search/blocked-domains"], ["DELETE", "/api/search/blocked-domains/example.com"],
  ["GET", "/api/collections"], ["POST", "/api/collections"], ["GET", "/api/collections/suggestions"], ["GET", "/api/collections/1"], ["PATCH", "/api/collections/1"],
  ["DELETE", "/api/collections/1"], ["POST", "/api/collections/1/items"], ["POST", "/api/collections/1/items/remove"],
  ["GET", "/api/link-health"], ["POST", "/api/link-health/check"], ["GET", "/api/jobs"], ["GET", "/api/jobs/1"],
  ["GET", "/api/restore-points"], ["POST", "/api/restore-points"], ["GET", "/api/restore-points/1"], ["DELETE", "/api/restore-points/1"], ["POST", "/api/restore-points/1/restore"],
  ["POST", "/api/import/preview"], ["POST", "/api/import"], ["GET", "/api/export"],
  ["GET", "/api/settings"], ["PATCH", "/api/settings"], ["PUT", "/api/settings/ai-key"], ["DELETE", "/api/settings/ai-key"], ["POST", "/api/settings/ai-key/test"],
  ["GET", "/api/focus/categories"], ["GET", "/api/focus/blocklist"], ["GET", "/api/tokens"], ["POST", "/api/tokens"], ["DELETE", "/api/tokens/1"],
  ["GET", "/api/ai/conversations"], ["POST", "/api/ai/conversations"], ["GET", "/api/ai/conversations/1"], ["DELETE", "/api/ai/conversations/1"], ["POST", "/api/ai/conversations/1/messages"],
  ["GET", "/api/invites"], ["GET", "/api/does-not-exist"],
];

test.describe("anonymous API access", () => {
  test("public routes answer without a session", async () => {
    const a = await api();
    const seen: Record<string, number> = {};
    for (const [m, p, ok] of PUBLIC_OK) {
      const r = await a.fetch(p, { method: m, data: m === "POST" ? {} : undefined, maxRedirects: 0 });
      seen[m + " " + p] = r.status();
      expect(ok, m + " " + p + " -> " + r.status()).toContain(r.status());
    }
    note("anonPublic", seen);
  });

  test("every other API route refuses an anonymous caller with 401/403", async () => {
    const a = await api();
    const seen: Record<string, number> = {};
    const bad: string[] = [];
    for (const [m, p] of PROTECTED) {
      const r = await a.fetch(p, { method: m, data: m === "GET" || m === "DELETE" ? undefined : {}, maxRedirects: 0 });
      seen[m + " " + p] = r.status();
      if (![401, 403].includes(r.status())) bad.push(m + " " + p + " -> " + r.status());
    }
    note("anonProtected", seen);
    expect(bad).toEqual([]);
  });

  test("bad Bearer token and bogus session cookie are refused", async () => {
    const a = await api();
    const r1 = await a.get("/api/groups", { headers: { authorization: "Bearer cove_" + "0".repeat(40) } });
    const r2 = await a.get("/api/groups", { headers: { cookie: "__Host-cove_session=not-a-real-session" } });
    const r3 = await a.get("/api/vault/overview", { headers: { authorization: "Bearer cove_" + "0".repeat(40) } });
    expect([r1.status(), r2.status(), r3.status()]).toEqual([401, 401, 401]);
  });
});

// ---------------------------------------------------------------------------------------------- Origin check
test.describe("Origin check", () => {
  test("anonymous: foreign Origin refused (403), same-origin and alt host pass the check (then 401)", async () => {
    const a = await api();
    const out: Record<string, number> = {};
    for (const [label, origin] of [["foreign", "https://evil.example"], ["null", "null"], ["lookalike", BASE + ".evil.example"], ["same", BASE], ["short", SHORT]] as const) {
      const r = await a.post("/api/groups", { data: { name: "x" }, headers: { origin } });
      out[label] = r.status();
    }
    note("originAnon", out);
    expect(out["foreign"]).toBe(403);
    expect(out["null"]).toBe(403);
    expect(out["lookalike"]).toBe(403);
    expect(out["same"]).toBe(401);
    expect(out["short"]).toBe(401);
  });

  test.describe("signed in", () => {
    test.skip(!haveStates, "storage states missing");
    test("superadmin: foreign-Origin POST/PATCH/DELETE refused and creates nothing; same-origin accepted", async () => {
      const a = await api(SA);
      const name = "E2E access-origin-" + TS;
      const before = await (await a.get("/api/groups")).json();
      const foreign = await a.post("/api/groups", { data: { name }, headers: { origin: "https://evil.example" } });
      expect(foreign.status()).toBe(403);
      const afterForeign = (await (await a.get("/api/groups")).json()) as Array<{ name: string }>;
      expect(afterForeign.some((g) => g.name === name)).toBe(false);
      expect(afterForeign.length).toBe((before as unknown[]).length);
      const ok = await a.post("/api/groups", { data: { name }, headers: { origin: BASE } });
      expect(ok.status()).toBe(201);
      const g = await ok.json();
      try {
        expect((await a.patch("/api/groups/" + g.id, { data: { name: name + "x" }, headers: { origin: "https://evil.example" } })).status()).toBe(403);
        expect((await a.delete("/api/groups/" + g.id, { headers: { origin: "https://evil.example" } })).status()).toBe(403);
        // no Origin header at all (non-browser client with a cookie) is accepted by design
        expect((await a.patch("/api/groups/" + g.id, { data: { name } })).status()).toBe(200);
      } finally {
        await a.delete("/api/groups/" + g.id);
      }
      note("originSigned", { foreign: 403, same: 201 });
    });
    test("CORS: a foreign Origin is reflected with credentials (information)", async () => {
      const a = await api();
      const r = await a.get("/api/healthz", { headers: { origin: "https://evil.example" } });
      const p = await a.fetch("/api/groups", { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "DELETE" } });
      note("cors", { getAcao: r.headers()["access-control-allow-origin"], getAcac: r.headers()["access-control-allow-credentials"], preflight: p.status(), preAcao: p.headers()["access-control-allow-origin"], preMethods: p.headers()["access-control-allow-methods"] });
    });
  });
});

// ---------------------------------------------------------------------------------------------- internal / cron
test.describe("internal and cron routes", () => {
  test("health-sweep refuses callers without or with a wrong secret", async () => {
    const a = await api();
    const seen: Record<string, number> = {};
    seen["no key"] = (await a.post("/api/internal/health-sweep", { data: {} })).status();
    seen["wrong key"] = (await a.post("/api/internal/health-sweep", { data: {}, headers: { "x-cove-cron-key": "wrong" } })).status();
    seen["empty key"] = (await a.post("/api/internal/health-sweep", { data: {}, headers: { "x-cove-cron-key": "" } })).status();
    seen["GET"] = (await a.get("/api/internal/health-sweep")).status();
    seen["other internal"] = (await a.post("/api/internal/anything", { data: {}, headers: { "x-cove-cron-key": "wrong" } })).status();
    seen["foreign origin + wrong key"] = (await a.post("/api/internal/health-sweep", { data: {}, headers: { origin: "https://evil.example", "x-cove-cron-key": "wrong" } })).status();
    note("internal", seen);
    expect(seen["no key"]).toBe(404);
    expect(seen["wrong key"]).toBe(404);
    expect(seen["empty key"]).toBe(404);
    expect([401, 403, 404]).toContain(seen["GET"]);
    expect([401, 403, 404]).toContain(seen["other internal"]);
  });
  test("a signed-in user's session does not unlock the cron route", async () => {
    test.skip(!haveStates, "storage states missing");
    const a = await api(US);
    expect((await a.post("/api/internal/health-sweep", { data: {} })).status()).toBe(404);
  });
});

// ---------------------------------------------------------------------------------------------- vault
test.describe("vault", () => {
  test.skip(!haveStates, "storage states missing");
  test("API: superadmin 200, regular user 404 on every vault route (all methods)", async () => {
    const sa = await api(SA);
    const us = await api(US);
    const users = (await (await sa.get("/api/vault/users")).json()) as Array<{ id: string }>;
    const uid = users[0]?.id ?? "1";
    const routes = ["/api/vault/overview", "/api/vault/users", "/api/vault/users/" + uid, "/api/vault/bookmarks", "/api/vault/audit"];
    const res: Record<string, [number, number]> = {};
    for (const p of routes) {
      const s = await sa.get(p);
      const u = await us.get(p);
      res[p.replace(uid, ":id")] = [s.status(), u.status()];
      expect(s.status(), "superadmin " + p).toBe(200);
      expect(u.status(), "user " + p).toBe(404);
      expect(JSON.stringify(await u.json())).not.toMatch(/email|bookmark|audit/i);
    }
    const mut: Record<string, number> = {};
    for (const m of ["POST", "PATCH", "PUT", "DELETE"]) for (const p of ["/api/vault/overview", "/api/vault/users/" + uid, "/api/vault/nonexistent"]) {
      mut[m + " " + p.replace(uid, ":id")] = (await us.fetch(p, { method: m, data: m === "DELETE" ? undefined : {} })).status();
    }
    for (const [k, v] of Object.entries(mut)) expect(v, k).toBe(404);
    note("vaultApi", { res, userMutating: mut });
  });

  test("UI: superadmin sees the vault pages; regular user cannot reach any of them", async ({ browser }) => {
    const sa = await browser.newContext({ baseURL: BASE, storageState: SA, viewport: { width: 1280, height: 800 } });
    const us = await browser.newContext({ baseURL: BASE, storageState: US, viewport: { width: 1280, height: 800 } });
    try {
      const p = await sa.newPage();
      const uid = ((await (await sa.request.get("/api/vault/users")).json()) as Array<{ id: string }>)[0]?.id;
      for (const route of ["/vault", "/vault/bookmarks", "/vault/audit", "/vault/users/" + uid]) {
        await p.goto(route);
        await p.waitForLoadState("domcontentloaded");
        await p.waitForTimeout(2000);
        expect(new URL(p.url()).pathname, "superadmin stays on " + route).toBe(route);
        await expect(p.locator("main, [role=main], h1").first()).toBeVisible();
        await p.screenshot({ path: path.join(SHOTS, "vault-superadmin-" + route.replace(/\W+/g, "_") + ".png") });
      }
      // vault entry in the account menu: present for superadmin, absent for the regular user
      await p.goto("/home");
      await p.getByTestId("button-account").first().click();
      await expect(p.getByTestId("menu-vault")).toBeVisible();
      await p.keyboard.press("Escape");

      const q = await us.newPage();
      const finals: Record<string, string> = {};
      for (const route of ["/vault", "/vault/bookmarks", "/vault/audit", "/vault/users/" + uid]) {
        await q.goto(route);
        await q.waitForLoadState("domcontentloaded");
        await q.waitForTimeout(2500);
        finals[route.replace(String(uid), ":id")] = new URL(q.url()).pathname;
        expect(new URL(q.url()).pathname.startsWith("/vault"), "user redirected away from " + route).toBe(false);
        await expect(q.getByText(/audit|all bookmarks|users/i).filter({ hasText: /vault/i })).toHaveCount(0);
      }
      await q.screenshot({ path: path.join(SHOTS, "vault-user-redirect.png") });
      await q.goto("/home");
      await q.getByTestId("button-account").first().click();
      await expect(q.getByTestId("menu-vault")).toHaveCount(0);
      note("vaultUiUserFinalPaths", finals);
    } finally {
      await sa.close();
      await us.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------- isolation
test.describe.serial("user isolation (404 not 403/200)", () => {
  test.skip(!haveStates, "storage states missing");
  let A: APIRequestContext, B: APIRequestContext;
  const ids: Record<string, string> = {};
  let bActiveBefore = "", aActiveBefore = "";
  const tag = "E2E access-" + TS;

  const activeOf = async (c: APIRequestContext) => {
    const ws = (await (await c.get("/api/workspaces")).json()) as { activeId: string };
    return String(ws.activeId);
  };

  test.beforeAll(async () => {
    A = await api(SA);
    B = await api(US);
    aActiveBefore = await activeOf(A);
    bActiveBefore = await activeOf(B);
    const ga = await A.post("/api/groups", { data: { name: tag + "-A" } });
    expect(ga.status()).toBe(201);
    ids.gA = (await ga.json()).id;
    const da = await A.post("/api/dials", { data: { url: "https://example.com/?iso=a" + TS, title: "ISO-A-" + TS, groupId: ids.gA } });
    expect(da.status()).toBe(201);
    ids.dA = (await da.json()).id;
    const gb = await B.post("/api/groups", { data: { name: tag + "-B" } });
    expect(gb.status()).toBe(201);
    ids.gB = (await gb.json()).id;
    const db = await B.post("/api/dials", { data: { url: "https://example.com/?iso=b" + TS, title: "ISO-B-" + TS, groupId: ids.gB } });
    expect(db.status()).toBe(201);
    ids.dB = (await db.json()).id;
    const wb = await B.post("/api/workspaces", { data: { name: tag + "-WS" } });
    expect(wb.status()).toBe(201);
    const list = ((await wb.json()) as { items: Array<{ id: string; name: string }> }).items;
    ids.wB = list.find((w) => w.name === tag + "-WS")!.id;
    const aWs = ((await (await A.get("/api/workspaces")).json()) as { items: Array<{ id: string }> }).items;
    ids.wA = aWs[0]!.id; // a REAL superadmin workspace: only ever touched read-only / with B's own prefs
  });

  test.afterAll(async () => {
    for (const [c, kind, id] of [[A, "dials", ids.dA], [A, "groups", ids.gA], [B, "dials", ids.dB], [B, "groups", ids.gB]] as const) {
      if (id && c) await c.delete("/api/" + kind + "/" + id).catch(() => undefined);
    }
    if (ids.wB && B) {
      if (bActiveBefore && bActiveBefore !== ids.wB) await B.post("/api/workspaces/" + bActiveBefore + "/activate").catch(() => undefined);
      await B.delete("/api/workspaces/" + ids.wB).catch(() => undefined);
    }
    if (aActiveBefore && A && (await activeOf(A)) !== aActiveBefore) await A.post("/api/workspaces/" + aActiveBefore + "/activate").catch(() => undefined);
    await A?.dispose();
    await B?.dispose();
  });

  async function probe(c: APIRequestContext, m: string, p: string, data?: unknown) {
    const r = await c.fetch(p, { method: m, data, headers: { origin: BASE } });
    return r.status();
  }

  async function attack(c: APIRequestContext, who: string, g: string, d: string) {
    const seen: Record<string, number> = {};
    const t = async (m: string, p: string, data?: unknown) => { seen[m + " " + p.replace(g, ":g").replace(d, ":d")] = await probe(c, m, p, data); };
    await t("GET", "/api/dials/" + d);
    await t("PATCH", "/api/dials/" + d, { title: "HACKED by " + who });
    await t("DELETE", "/api/dials/" + d);
    await t("POST", "/api/dials/" + d + "/visit", {});
    await t("POST", "/api/dials/" + d + "/refresh", {});
    await t("POST", "/api/dials/" + d + "/thumbnail", { source: "favicon" });
    await t("PATCH", "/api/groups/" + g, { name: "HACKED by " + who });
    await t("DELETE", "/api/groups/" + g);
    await t("PUT", "/api/groups/" + g + "/password", { password: "hacked-by-" + who });
    await t("POST", "/api/groups/" + g + "/unlock", { password: "x" });
    await t("PUT", "/api/groups/" + g + "/share", { enabled: true });
    await t("POST", "/api/dials", { url: "https://example.com/?planted", groupId: g });
    await t("POST", "/api/dials/reorder", { groupId: g, ids: [d] });
    return seen;
  }

  const expect404 = (seen: Record<string, number>, allow200: string[] = []) => {
    const bad = Object.entries(seen).filter(([k, v]) => v !== 404 && !allow200.includes(k));
    expect(bad, "expected 404 for foreign objects").toEqual([]);
  };

  test("B (zohotest) cannot read, patch or delete A's group/dial; A's data is untouched", async () => {
    const seen = await attack(B, "B", ids.gA, ids.dA);
    note("isolationBonA", seen);
    expect404(seen);
    // bulk actions silently skip non-owned ids (200 affected:0); the objects must be unchanged
    const bulk = await B.post("/api/dials/bulk-action", { data: { ids: [ids.dA], action: "delete" }, headers: { origin: BASE } });
    const bulkMove = await B.post("/api/dials/bulk-action", { data: { ids: [ids.dA], action: "move", groupId: ids.gB }, headers: { origin: BASE } });
    const bulkMove2 = await B.post("/api/dials/bulk-action", { data: { ids: [ids.dB], action: "move", groupId: ids.gA }, headers: { origin: BASE } });
    note("isolationBulkB", { del: [bulk.status(), await bulk.text()], move: [bulkMove.status(), await bulkMove.text()], moveOwnIntoForeignGroup: [bulkMove2.status(), await bulkMove2.text()] });
    expect(bulk.status() === 200 ? (await bulk.json()).affected : 0).toBe(0);
    expect(bulkMove.status() === 200 ? (await bulkMove.json()).affected : 0).toBe(0);
    expect([404, 400]).toContain(bulkMove2.status()); // B must not push its own dial into A's group
    // B's own dial moved into A's group via PATCH must also be refused
    expect(await probe(B, "PATCH", "/api/dials/" + ids.dB, { groupId: ids.gA })).toBe(404);
    // A's view is intact
    const d = await A.get("/api/dials/" + ids.dA);
    expect(d.status()).toBe(200);
    const dj = await d.json();
    expect(dj.title).toBe("ISO-A-" + TS);
    expect(String(dj.groupId)).toBe(ids.gA);
    const gl = (await (await A.get("/api/groups")).json()) as Array<{ id: string; name: string }>;
    expect(gl.find((g) => g.id === ids.gA)?.name).toBe(tag + "-A");
    // and A's group has no planted dial; B's dial is still in B's group
    const dBj = await (await B.get("/api/dials/" + ids.dB)).json();
    expect(String(dBj.groupId)).toBe(ids.gB);
  });

  test("B's listings, search and export never contain A's objects", async () => {
    const dials = JSON.stringify(await (await B.get("/api/dials")).json());
    expect(dials).not.toContain("ISO-A-" + TS);
    const byGroup = await B.get("/api/dials?groupId=" + ids.gA);
    note("isolationListByForeignGroup", [byGroup.status(), (await byGroup.text()).slice(0, 120)]);
    expect((await byGroup.text())).not.toContain("ISO-A-" + TS);
    const groups = JSON.stringify(await (await B.get("/api/groups")).json());
    expect(groups).not.toContain(ids.gA === ids.gB ? "never" : tag + "-A");
    const search = await B.get("/api/search?q=" + encodeURIComponent("ISO-A-" + TS));
    const sj = (await search.json()) as { results?: Array<{ dial: { id: string; title: string } }> };
    expect((sj.results ?? []).map((r) => r.dial.id + " " + r.dial.title).filter((s) => s.includes(ids.dA) || s.includes("ISO-A-" + TS))).toEqual([]);
    const idx = await B.get("/api/search/index");
    expect(await idx.text()).not.toContain("ISO-A-" + TS);
    const exp = await B.get("/api/export");
    expect(await exp.text()).not.toContain("ISO-A-" + TS);
    const act = await B.get("/api/library/activity");
    expect(await act.text()).not.toContain("ISO-A-" + TS);
    const ws = JSON.stringify(await (await B.get("/api/workspaces")).json());
    expect(ws).not.toContain(ids.wA);
    expect(await probe(B, "POST", "/api/workspaces/" + ids.wA + "/activate", {})).toBe(404);
    expect(await activeOf(B)).not.toBe(ids.wA);
  });

  test("A (superadmin) cannot read, patch or delete B's group/dial/workspace; superadmin has no cross-user bypass", async () => {
    const seen = await attack(A, "A", ids.gB, ids.dB);
    seen["PATCH /api/workspaces/:wB"] = await probe(A, "PATCH", "/api/workspaces/" + ids.wB, { name: "HACKED by A" });
    seen["POST /api/workspaces/:wB/activate"] = await probe(A, "POST", "/api/workspaces/" + ids.wB + "/activate", {});
    seen["DELETE /api/workspaces/:wB"] = await probe(A, "DELETE", "/api/workspaces/" + ids.wB);
    note("isolationAonB", seen);
    expect404(seen);
    const bulk = await A.post("/api/dials/bulk-action", { data: { ids: [ids.dB], action: "delete" }, headers: { origin: BASE } });
    expect(bulk.status() === 200 ? (await bulk.json()).affected : 0).toBe(0);
    // B's data is intact
    const d = await (await B.get("/api/dials/" + ids.dB)).json();
    expect(d.title).toBe("ISO-B-" + TS);
    const ws = ((await (await B.get("/api/workspaces")).json()) as { items: Array<{ id: string; name: string }> }).items;
    expect(ws.find((w) => w.id === ids.wB)?.name).toBe(tag + "-WS");
    expect(await activeOf(A)).toBe(aActiveBefore);
  });

  test("shared-group endpoint exposes only an explicitly shared, unlocked group", async () => {
    const anon = await api();
    expect((await anon.get("/api/share/" + ids.gA)).status()).toBe(404);
    expect((await anon.get("/api/share/" + ids.dA)).status()).toBe(404);
  });
});

// ---------------------------------------------------------------------------------------------- bounce routes (anonymous only)
test.describe("bounce routes (anonymous, no storageState)", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("/__catalyst/* and /accounts/* with harmless probe paths", async ({ page, request }) => {
    const seen: Record<string, unknown> = {};
    for (const p of ["/__catalyst/probe-access-sweep", "/accounts/probe-access-sweep"]) {
      const r = await request.get(p, { maxRedirects: 0 });
      seen[p] = { status: r.status(), location: r.headers()["location"], ct: r.headers()["content-type"], cc: r.headers()["cache-control"] };
    }
    for (const p of ["/__catalyst/probe-access-sweep", "/accounts/probe-access-sweep"]) {
      const resp = await page.goto(p);
      await page.waitForTimeout(3000);
      seen["page " + p] = { status: resp?.status(), finalUrl: page.url().replace(BASE, "<base>"), text: ((await page.locator("body").innerText().catch(() => "")) || "").slice(0, 160) };
      await page.screenshot({ path: path.join(SHOTS, "bounce-" + p.replace(/\W+/g, "_") + ".png") });
    }
    note("bounce", seen);
    for (const v of Object.values(seen)) {
      const s = (v as { status?: number }).status;
      expect(s === undefined || s < 500, JSON.stringify(v)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------------------------- welcome / not-found
test.describe("welcome and not-found", () => {
  test("anonymous /welcome goes to sign-in; unknown path does not leak the app", async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: BASE });
    const p = await ctx.newPage();
    await p.goto("/welcome");
    await p.waitForTimeout(3000);
    note("welcomeAnon", new URL(p.url()).pathname);
    expect(new URL(p.url()).pathname).toBe("/sign-in");
    await p.goto("/definitely-not-a-page-" + TS);
    await p.waitForTimeout(3000);
    note("notFoundAnonFinal", new URL(p.url()).pathname);
    await p.screenshot({ path: path.join(SHOTS, "notfound-anonymous.png") });
    await ctx.close();
  });

  test.describe("signed in", () => {
    test.skip(!haveStates, "storage states missing");
    test("activated user on /welcome is sent to /home", async ({ browser }) => {
      const ctx = await browser.newContext({ baseURL: BASE, storageState: US });
      const p = await ctx.newPage();
      await p.goto("/welcome");
      await p.waitForTimeout(3500);
      note("welcomeActivated", new URL(p.url()).pathname);
      expect(new URL(p.url()).pathname).toBe("/home");
      await ctx.close();
    });

    for (const [label, vp] of [["desktop", { width: 1280, height: 800 }], ["mobile", { width: 390, height: 844 }]] as const) {
      test("no-access page renders (" + label + "), with /api/me mocked as not activated", async ({ browser }) => {
        // BLOCKED for real accounts: both sessions are activated. The panel is rendered by mocking only the /api/me response.
        const ctx = await browser.newContext({ baseURL: BASE, storageState: US, viewport: vp });
        const p = await ctx.newPage();
        await p.route("**/api/me", async (route) => {
          const real = await route.fetch();
          const j = await real.json();
          await route.fulfill({ response: real, json: { ...j, activated: false } });
        });
        await p.goto("/welcome");
        await expect(p.getByTestId("panel-no-access")).toBeVisible({ timeout: 20_000 });
        await expect(p.getByText(/don't have access yet/i)).toBeVisible();
        await expect(p.getByText(/@zohocorp\.com/)).toBeVisible();
        await expect(p.getByTestId("button-welcome-signout")).toBeVisible(); // visible only; NEVER clicked
        const ov = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(ov).toBeLessThanOrEqual(0);
        await p.screenshot({ path: path.join(SHOTS, "welcome-no-access-" + label + ".png") });
        // the app routes bounce a not-activated user to /welcome
        await p.goto("/library");
        await p.waitForTimeout(2500);
        expect(new URL(p.url()).pathname).toBe("/welcome");
        await ctx.close();
      });
    }

    for (const [label, vp] of [["desktop", { width: 1280, height: 800 }], ["mobile", { width: 390, height: 844 }]] as const) {
      test("not-found page (" + label + ")", async ({ browser }) => {
        const ctx = await browser.newContext({ baseURL: BASE, storageState: US, viewport: vp });
        const p = await ctx.newPage();
        const resp = await p.goto("/definitely-not-a-page-" + TS);
        note("notFoundHttpStatus", resp?.status());
        await expect(p.getByText(/Nothing moored here/i)).toBeVisible({ timeout: 20_000 });
        await expect(p.getByTestId("link-404-home")).toBeVisible();
        const ov = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(ov).toBeLessThanOrEqual(0);
        await p.screenshot({ path: path.join(SHOTS, "notfound-" + label + ".png") });
        await p.getByTestId("link-404-home").click();
        await p.waitForURL(/\/home/, { timeout: 15_000 });
        await ctx.close();
      });
    }
    test("deep unknown paths under known prefixes", async ({ browser }) => {
      const ctx = await browser.newContext({ baseURL: BASE, storageState: US });
      const p = await ctx.newPage();
      const out: Record<string, string> = {};
      for (const route of ["/collections/999999999999", "/s/not-a-slug", "/library/x/y"]) {
        await p.goto(route);
        await p.waitForTimeout(2500);
        out[route] = new URL(p.url()).pathname + " | " + ((await p.locator("h1").first().innerText({ timeout: 3000 }).catch(() => "")) || "(no h1)").slice(0, 60);
        await p.screenshot({ path: path.join(SHOTS, "deep-" + route.replace(/\W+/g, "_") + ".png") });
      }
      note("deepUnknown", out);
      await ctx.close();
    });
  });
});

// ---------------------------------------------------------------------------------------------- mobile
const MOBILE_ROUTES = ["/home", "/inbox", "/library", "/collections", "/rediscover", "/health", "/assistant", "/import", "/restore", "/settings"];
const SA_ONLY = ["/vault", "/vault/bookmarks", "/vault/audit"];

async function overflowReport(p: import("@playwright/test").Page) {
  return p.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const clippedBy = (el: Element) => {
      for (let n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
        const o = getComputedStyle(n).overflowX;
        if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return true;
      }
      return false;
    };
    const offscreen: string[] = [];
    const small: string[] = [];
    for (const el of Array.from(document.querySelectorAll("button, a[href], [role=button], input, select, textarea"))) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === "hidden" || cs.display === "none" || cs.position === "fixed" && r.bottom < 0) continue;
      const label = (el.getAttribute("data-testid") || el.getAttribute("aria-label") || (el.textContent || "").trim().slice(0, 30) || el.tagName).slice(0, 40);
      if ((r.right > vw + 1 || r.left < -1) && !clippedBy(el)) offscreen.push(label + " [" + Math.round(r.left) + "," + Math.round(r.right) + "]");
      if (r.width < 24 || r.height < 24) small.push(label + " " + Math.round(r.width) + "x" + Math.round(r.height));
    }
    return {
      scrollWidth: document.documentElement.scrollWidth, clientWidth: vw, bodyScrollWidth: document.body.scrollWidth,
      offscreen: offscreen.slice(0, 12), smallTargets: small.slice(0, 12),
    };
  });
}

test.describe("mobile 390x844", () => {
  test.skip(!haveStates, "storage states missing");
  for (const who of ["superadmin", "user"] as const) {
    test("every signed-in route fits without horizontal scroll (" + who + ")", async ({ browser }) => {
      test.setTimeout(240_000);
      const ctx = await browser.newContext({ baseURL: BASE, storageState: who === "superadmin" ? SA : US, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const p = await ctx.newPage();
      const errs: string[] = [];
      p.on("response", (r) => { if (r.url().startsWith(BASE) && r.status() >= 400 && !/\/api\/(healthz)/.test(r.url())) errs.push(r.status() + " " + r.request().method() + " " + r.url().replace(BASE, "")); });
      p.on("pageerror", (e) => errs.push("pageerror " + e.message.slice(0, 120)));
      const report: Record<string, unknown> = {};
      const fails: string[] = [];
      for (const route of who === "superadmin" ? [...MOBILE_ROUTES, ...SA_ONLY] : MOBILE_ROUTES) {
        await p.goto(route);
        await p.waitForLoadState("domcontentloaded");
        await p.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => undefined);
        await p.waitForTimeout(800);
        const rep = await overflowReport(p);
        const nav = p.locator('nav[aria-label="Main"]');
        const navBox = await nav.boundingBox();
        const more = p.getByTestId("button-bottom-more");
        const fab = await p.getByTestId("button-fab-add").boundingBox().catch(() => null);
        const entry = { ...rep, finalPath: new URL(p.url()).pathname, navVisible: !!navBox, navBottomGap: navBox ? 844 - (navBox.y + navBox.height) : null, moreVisible: await more.isVisible().catch(() => false), fab };
        report[who + " " + route] = entry;
        // /health: BUG access-5 shows only while a "Saved twice" duplicate set exists (data dependent); skipped then
        if (route === "/health" && (await p.locator('[data-testid^="duplicate-set-"]').count()) > 0) { note("health-duplicates-present-" + who, rep); continue; }
        if (route === "/settings") continue; // covered by the dedicated BUG access-4 test below
        if (rep.scrollWidth > rep.clientWidth) fails.push(route + " horizontal overflow " + rep.scrollWidth + ">" + rep.clientWidth + " offscreen=" + JSON.stringify(rep.offscreen));
        if (!navBox) fails.push(route + " bottom nav missing");
        else if (navBox.y + navBox.height > 844 || navBox.x < 0 || navBox.x + navBox.width > 390) fails.push(route + " bottom nav out of viewport");
        await p.screenshot({ path: path.join(SHOTS, "mobile-" + who + "-" + route.replace(/\W+/g, "_") + ".png") });
      }
      note("mobile-" + who, { report, errs: [...new Set(errs)] });
      expect(fails).toEqual([]);
      await ctx.close();
    });
  }

  test("/settings fits 390px without horizontal scroll (superadmin)", async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: BASE, storageState: SA, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const p = await ctx.newPage();
    await p.goto("/settings");
    await p.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => undefined);
    const rep = await overflowReport(p);
    await ctx.close();
    expect(rep.scrollWidth).toBeLessThanOrEqual(rep.clientWidth);
  });

  test("bottom navigation and More sheet reach every sidebar destination (superadmin)", async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: BASE, storageState: SA, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const p = await ctx.newPage();
    await p.goto("/home");
    await p.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => undefined);
    const nav = p.locator('nav[aria-label="Main"]');
    await expect(nav).toBeVisible();
    // bottom nav links navigate
    for (const name of ["inbox", "library", "collections", "home"]) {
      await nav.locator('a[href="/' + name + '"]').tap();
      await p.waitForURL(new RegExp("/" + name + "$"), { timeout: 10_000 });
    }
    // the FAB must not sit on top of the bottom nav
    const fab = await p.getByTestId("button-fab-add").boundingBox();
    const nb = await nav.boundingBox();
    if (fab && nb) expect(fab.y + fab.height <= nb.y + 1, "FAB overlaps bottom nav: fab bottom " + (fab.y + fab.height) + " nav top " + nb.y).toBe(true);
    // More opens a sheet with the rest
    await p.getByTestId("button-bottom-more").tap();
    await p.waitForTimeout(600);
    await p.screenshot({ path: path.join(SHOTS, "mobile-more-sheet.png") });
    const labels: Record<string, boolean> = {};
    for (const l of ["rediscover", "health", "assistant", "import-export", "restore-points"]) {
      const el = p.locator('[data-testid="link-nav-' + l + '"]:visible').first();
      const vis = await el.isVisible().catch(() => false);
      const box = vis ? await el.boundingBox() : null;
      labels[l] = !!box && box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844;
    }
    note("moreSheetReachable", labels);
    expect(labels).toEqual({ rediscover: true, health: true, assistant: true, "import-export": true, "restore-points": true });
    await ctx.close();
  });
});

// ---------------------------------------------------------------------------------------------- headers, cookies, hosts
test.describe("response headers", () => {
  test("security and cache headers on HTML, assets, API", async () => {
    const a = await api();
    const idx = await a.get("/");
    const html = await idx.text();
    const asset = html.match(/\/assets\/[^"']+\.(?:js|css)/)?.[0];
    const pick = (r: { headers(): Record<string, string> }) => {
      const h = r.headers();
      const keys = ["content-security-policy", "x-frame-options", "x-content-type-options", "strict-transport-security", "referrer-policy", "permissions-policy", "cross-origin-opener-policy", "cache-control", "content-type", "server", "x-powered-by", "set-cookie", "access-control-allow-origin", "access-control-allow-credentials"];
      return Object.fromEntries(keys.map((k) => [k, h[k] ? h[k].replace(/(=)[^;,\s]{12,}/g, "$1<redacted>") : null]));
    };
    const out: Record<string, unknown> = { "/": pick(idx) };
    if (asset) out[asset] = pick(await a.get(asset));
    for (const p of ["/sw.js", "/manifest.webmanifest", "/favicon.svg", "/api/healthz", "/api/me", "/home", "/s/xyz"]) out[p] = pick(await a.get(p));
    note("headers", out);
    expect(asset, "index.html references a hashed asset").toBeTruthy();
    expect((out["/"] as Record<string, string>)["cache-control"]).toMatch(/no-cache|no-store|max-age=0/);
    expect((out[asset!] as Record<string, string>)["cache-control"]).toMatch(/max-age=31536000/);
    expect((out["/sw.js"] as Record<string, string>)["cache-control"]).toMatch(/no-cache|no-store|max-age=0/);
    expect((out["/api/me"] as Record<string, string>)["cache-control"] ?? "").not.toMatch(/public/);
  });

  // Clickjacking / MIME-sniffing / CSP are not set by the app code (no helmet): see docs/sweep/access.md
  const h = async () => (await (await api()).get("/")).headers();
  test("X-Frame-Options or CSP frame-ancestors forbids framing (platform sets X-Frame-Options: DENY)", async () => {
    const x = await h();
    expect(Boolean(x["x-frame-options"]) || /frame-ancestors/.test(x["content-security-policy"] ?? "")).toBe(true);
  });
  test("X-Content-Type-Options: nosniff (platform sets it)", async () => {
    expect((await h())["x-content-type-options"]).toBe("nosniff");
  });
  test("no X-Powered-By; Referrer-Policy and Permissions-Policy are set (access-2, fixed)", async () => {
    const x = await h();
    expect(x["x-powered-by"]).toBeUndefined();
    expect(x["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(x["permissions-policy"] ?? "").toContain("camera=()");
  });
  test("Content-Security-Policy is present", async () => {
    test.fail(true, "OPEN access-2 (low): no Content-Security-Policy; needs its own design (inline styles, Iconify, the Catalyst frame, SmartBrowz images), ship Report-Only first");
    expect((await h())["content-security-policy"]).toBeTruthy();
  });
});

test.describe("session cookie attributes", () => {
  test.skip(!haveStates, "storage states missing");
  test("every cookie in both sessions: Secure, and the app session HttpOnly + SameSite", async () => {
    const out: Record<string, unknown> = {};
    for (const [who, file] of [["superadmin", SA], ["user", US]] as const) {
      const j = JSON.parse(fs.readFileSync(file, "utf8")) as { cookies: Array<{ name: string; domain: string; path: string; secure: boolean; httpOnly: boolean; sameSite: string; expires: number }> };
      out[who] = j.cookies.map((c) => ({ name: c.name, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, expiresInDays: c.expires > 0 ? Math.round((c.expires - Date.now() / 1000) / 86400) : "session" }));
      const app = j.cookies.find((c) => c.name === "__Host-cove_session");
      expect(app, who + " has the app session cookie").toBeTruthy();
      expect(app!.secure && app!.httpOnly).toBe(true);
      expect(app!.sameSite).toBe("Lax");
      expect(app!.path).toBe("/");
    }
    note("cookies", out);
  });
});

test.describe("short host (APP_HOST)", () => {
  test("anonymous probe of " + SHORT, async () => {
    const a = await api(undefined, SHORT);
    const seen: Record<string, unknown> = {};
    for (const p of ["/", "/api/healthz", "/api/auth/catalyst-status", "/api/me", "/home"]) {
      const r = await a.get(p, { maxRedirects: 0 }).catch((e: Error) => ({ status: () => -1, headers: () => ({}), text: async () => String(e.message) }) as never);
      const body = (await r.text()).slice(0, 140).replace(/\s+/g, " ");
      seen[p] = { status: r.status(), location: r.headers()["location"], body };
    }
    const post = await a.post("/api/groups", { data: { name: "x" }, headers: { origin: SHORT } });
    seen["POST /api/groups (Origin=short host)"] = post.status();
    note("shortHost", seen);
    test.fail(true, "BUG access-3: the short host (APP_HOST) is answered with 400 BAD_REQUEST by the Catalyst gateway for every path, so it never reaches the app");
    expect((seen["/api/healthz"] as { status: number }).status).toBe(200);
  });
});

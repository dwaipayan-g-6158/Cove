import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";

// The Vault's per-person library, against the real app and the in-memory Data Store.
// Env is set before the app is imported (auth reads AUTH_MODE at load).
Object.assign(process.env, { COVE_DATA: "memory", AUTH_MODE: "dev", COVE_SUPERADMIN_EMAILS: "dev@localhost", DEV_USER_EMAIL: "dev@localhost", LOG_LEVEL: "silent" });

const ALL = "ROWID IS NOT NULL";
const ME = "dev-local-user";
type Call = { m: string; table: string; where: string };
const calls: Call[] = [];
let server: Server;
let base = "";
let ds: typeof import("@workspace/datastore");

async function get(path: string): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path);
  return { status: r.status, body: await r.json().catch(() => null) };
}

before(async () => {
  ds = await import("@workspace/datastore");
  for (const m of ["select", "first", "count", "insert", "update"] as const) {
    const orig = ds.MemoryStore.prototype[m] as (...a: unknown[]) => Promise<unknown>;
    (ds.MemoryStore.prototype as any)[m] = function (table: string, ...rest: unknown[]) {
      calls.push({ m, table, where: String(rest[0] ?? "") });
      return orig.call(this, table, ...rest);
    };
  }
  const app = (await import("../app")).default;
  server = app.listen(0);
  await once(server, "listening");
  base = "http://localhost:" + (server.address() as { port: number }).port + "/api";

  await get("/me"); // creates the dev user
  const st = ds.sharedMemoryStore();
  const ws = await ds.workspaces.create(st, ME, { name: "Work", position: 0 });
  const g1 = await ds.groups.create(st, ME, { workspaceId: ws.id, name: "Dev tools", position: 0 });
  await ds.groups.create(st, ME, { workspaceId: ws.id, name: "Docs", position: 1 });
  const dial = (userKey: string, n: string, over: Record<string, unknown> = {}) =>
    ds.dials.create(st, userKey, { url: "https://example.com/" + n, normalizedUrl: "example.com/" + n, title: "Link " + n, domain: "example.com", position: 0, ...over });
  await dial(ME, "a", { groupId: g1.id });
  await dial(ME, "b", { groupId: g1.id, position: 1 });
  await dial(ME, "inbox", { inbox: true });
  await ds.collections.create(st, ME, { name: "Reading" });
  // Somebody else's rows must never show up in this person's numbers.
  await ds.users.create(st, "other-user", { email: "other@acme.test" });
  await dial("other-user", "theirs");
});

after(() => { server?.close(); });

describe("GET /vault/users/:id", () => {
  it("returns the person's workspaces with their group counts", async () => {
    const { status, body } = await get("/vault/users/" + ME);
    assert.equal(status, 200);
    assert.deepEqual(body.workspaces.map((w: any) => [w.name, w.groupCount]), [["Work", 2]]);
  });

  it("summarises the person exactly as the people list does", async () => {
    const list = (await get("/vault/users")).body as Array<{ id: string }>;
    const row = list.find((u) => u.id === ME);
    const { body } = await get("/vault/users/" + ME);
    assert.deepEqual(body.user, row);
    assert.deepEqual([body.user.dialCount, body.user.groupCount, body.user.collectionCount], [3, 2, 1]);
  });

  it("does not scan the whole platform to open one person", async () => {
    calls.length = 0;
    const { status } = await get("/vault/users/" + ME);
    assert.equal(status, 200);
    const scans = calls.filter((c) => c.m === "select" && c.where.includes(ALL)).map((c) => c.table);
    assert.deepEqual(scans, []);
  });

  // Reads the Data Store directly: GET /vault/audit itself writes a "view_audit" row, so polling through it would count its own call.
  const countOf = async (action: string) => (await ds.sharedMemoryStore().select(ds.T.adminAudit, ALL)).filter((r) => r.action === action).length;

  it("writes no audit row for opening a library, found or not", async () => {
    const before = await countOf("view_library");
    assert.equal((await get("/vault/users/" + ME)).status, 200);
    assert.equal((await get("/vault/users/nobody")).status, 404);
    assert.equal(await countOf("view_library"), before);
  });
});

describe("GET /vault/bookmarks", () => {
  it("writes no audit row for the flat list", async () => {
    const countOf = async (action: string) => (await ds.sharedMemoryStore().select(ds.T.adminAudit, ALL)).filter((r) => r.action === action).length;
    const before = await countOf("view_all_bookmarks");
    assert.equal((await get("/vault/bookmarks")).status, 200);
    assert.equal(await countOf("view_all_bookmarks"), before);
  });
});

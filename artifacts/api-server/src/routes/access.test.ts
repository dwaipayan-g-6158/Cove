import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import { sha256 } from "../lib/crypto";

// Who can read or change whose rows, against the real app and the in-memory Data Store.
// User A is the dev user (every cookie-less request in dev auth). User B is a second user who calls with a
// personal "cove_…" token. Env is set before the app is imported (auth reads AUTH_MODE at load).
Object.assign(process.env, {
  COVE_DATA: "memory",
  AUTH_MODE: "dev",
  COVE_SUPERADMIN_EMAILS: "nobody@acme.test",
  DEV_USER_EMAIL: "dev@localhost",
  SESSION_SECRET: "access-test-not-a-secret-0123456789",
  LOG_LEVEL: "silent",
  // The Origin check compares against these when set; pin them so a developer's shell cannot change the result.
  APP_HOST: "",
  APP_ALT_HOSTS: "",
});

type Who = "A" | "B";
type Ids = { tag: string; workspaceId: string; groupId: string; dialId: string; collectionId: string; restorePointId: string; conversationId: string; tokenId: string; jobId: string; thumbKey: string };
const USER: Record<Who, string> = { A: "dev-local-user", B: "user-b" };
const TOKEN_B = "cove_" + "b".repeat(40);
let server: Server;
let base = "";
let ds: typeof import("@workspace/datastore");
let thumbs: typeof import("../lib/thumbnails");

async function call(as: Who, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const h: Record<string, string> = { ...headers };
  if (as === "B") h["authorization"] = "Bearer " + TOKEN_B;
  if (body !== undefined) h["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
}

let seeded = 0;
/** One workspace (plus a second so it can be deleted), a group in it, a dial in the group, a collection holding the dial, a restore point and an AI conversation. */
async function seed(who: Who): Promise<Ids> {
  const st = ds.sharedMemoryStore();
  const user = USER[who];
  const tag = `zz-${who.toLowerCase()}-private-${++seeded}`;
  const ws = await ds.workspaces.create(st, user, { name: `${tag} workspace`, position: seeded });
  await ds.workspaces.create(st, user, { name: `${tag} keeper`, position: seeded + 1000 });
  const g = await ds.groups.create(st, user, { workspaceId: ws.id, name: `${tag} group`, position: 0 });
  const d = await ds.dials.create(st, user, {
    url: `https://${tag}.example.test/`,
    normalizedUrl: `${tag}.example.test/`,
    title: `${tag} link`,
    domain: `${tag}.example.test`,
    position: 0,
    groupId: g.id,
  });
  const c = await ds.collections.create(st, user, { name: `${tag} collection` });
  await ds.collections.addItems(st, user, c.id, [d.id]);
  // A stored picture on the dial, an API token and a job, so requests that touch any of them show up in the snapshot.
  // Stored in the memory store's context, as a request would: outside one the picture goes to disk and the route never finds it.
  const thumbKey = await ds.runWithStore(st, () => thumbs.storeImage(Buffer.from(`picture of ${tag}`), "image/png"));
  assert.equal(await blobOf(thumbKey), `200:picture of ${tag}`, "the seeded picture is served, or the picture part of the snapshot checks nothing");
  await ds.dials.update(st, d.id, { thumbnailUrl: thumbs.thumbnailPublicUrl(thumbKey), thumbnailSource: "capture" });
  const token = await ds.apiTokens.create(st, { userKey: user, name: `${tag} token`, prefix: "cove_zzzz…", tokenHash: sha256(`cove_${tag}`) });
  // The columns createJob writes; createJob itself needs a request's store.
  const job = await st.insert(ds.T.jobs, { user_key: user, kind: "health", total: 0, processed: 0, failed: 0, status: "done", message: `${tag} job`, created_at: new Date(), finished_at: new Date() });
  await call(who, "GET", "/settings"); // creates the settings row
  assert.equal((await call(who, "POST", "/search/saved", { query: `${tag} saved search` })).status, 200);
  // Restore points and conversations are created through the API, as the owner, because their rows are built by the routes.
  const rp = await call(who, "POST", "/restore-points", { name: `${tag} restore point` });
  const conv = await call(who, "POST", "/ai/conversations", { title: `${tag} chat` });
  assert.equal(rp.status, 201);
  assert.equal(conv.status, 201);
  return { tag, workspaceId: ws.id, groupId: g.id, dialId: d.id, collectionId: c.id, restorePointId: rp.body.id, conversationId: conv.body.id, tokenId: token.id, jobId: String(job.id), thumbKey };
}

/** Which parts of two snapshots differ, so a failure says where. */
function changedParts(before: string, after: string): string {
  const b = JSON.parse(before), a = JSON.parse(after);
  const out: string[] = [];
  for (const k of Object.keys(b)) {
    if (k === "byUser") {
      for (let i = 0; i < b.byUser.length; i++) if (JSON.stringify(b.byUser[i]) !== JSON.stringify(a.byUser[i])) out.push("byUser:" + b.byUser[i][0]);
    } else if (JSON.stringify(b[k]) !== JSON.stringify(a[k])) out.push(k);
  }
  return out.join(", ");
}

/** The picture's bytes, as the browser would get them. */
async function blobOf(key: string): Promise<string> {
  const r = await fetch(`${base}/thumbnails/${key}`);
  return `${r.status}:${r.status === 200 ? await r.text() : ""}`;
}

/** Everything of one user's seeded set that a request could change, read straight from the Data Store. */
async function snapshot(who: Who, ids: Ids): Promise<string> {
  const st = ds.sharedMemoryStore();
  const user = USER[who];
  return JSON.stringify({
    dial: await ds.dials.byIds(st, user, [ids.dialId]),
    group: await ds.groups.owned(st, user, ids.groupId),
    workspaces: await ds.workspaces.list(st, user),
    collection: await ds.collections.owned(st, user, ids.collectionId),
    items: await ds.collections.items(st, user, { collectionIds: [ids.collectionId] }),
    restorePoint: await st.first(ds.T.restorePoints, `ROWID = ${ds.id(ids.restorePointId)}`),
    conversation: await st.first(ds.T.aiConversations, `ROWID = ${ds.id(ids.conversationId)}`),
    // Rows that hang off the user, not off one of the seeded ids: settings and preferences, the activity log, the search index
    // (passages), what was searched, saved, pinned and blocked, tokens and jobs; and the stored picture itself.
    // Limited to this seed's rows (its dial, or its unique tag): an earlier test's restore queues background enrichment of the dials it
    // brought back, and those rows can land while this test is comparing. The settings row has one writer, so it is compared whole.
    byUser: await Promise.all(
      [ds.T.userSettings, ds.T.activity, ds.T.passages, ds.T.searchSelections, ds.T.searchHistory, ds.T.searchPins, ds.T.savedSearches, ds.T.blockedDomains, ds.T.jobs, ds.T.apiTokens].map(
        async (table) => [
          table,
          (await st.select(table, `user_key = ${ds.q(user)}`)).filter(
            (row) => table === ds.T.userSettings || String(row.dial_id) === ids.dialId || JSON.stringify(row).includes(ids.tag),
          ),
        ],
      ),
    ),
    // The stored object itself, not GET /thumbnails/:key: that route keeps a copy in a cache that a delete does not clear.
    picture: (await st.getObject(`thumbs/${ids.thumbKey}`))?.toString() ?? null,
  });
}

before(async () => {
  ds = await import("@workspace/datastore");
  thumbs = await import("../lib/thumbnails");
  const app = (await import("../app")).default;
  server = app.listen(0);
  await once(server, "listening");
  base = "http://localhost:" + (server.address() as { port: number }).port + "/api";

  await call("A", "GET", "/me"); // creates the dev user
  const st = ds.sharedMemoryStore();
  await ds.users.create(st, USER.B, { email: "b@acme.test", emailVerified: true, name: "User B", activatedAt: new Date() });
  await ds.apiTokens.create(st, { userKey: USER.B, name: "access test", prefix: TOKEN_B.slice(0, 9), tokenHash: sha256(TOKEN_B) });
});

after(() => {
  server?.close();
});

describe("tokens", () => {
  it("user B's token reaches user B, and the dev user stays A", async () => {
    assert.equal((await call("B", "GET", "/me")).body.email, "b@acme.test");
    assert.equal((await call("A", "GET", "/me")).body.email, "dev@localhost");
  });
});

// [method, path, body] for one request on the victim's rows (v). "mine" is the caller's own set, for requests that carry one of the caller's ids.
type Req = [method: string, path: string, body?: unknown];
const OPS: Array<{ name: string; owner: number; req: (v: Ids, mine: Ids) => Req }> = [
  { name: "GET /dials/:id", owner: 200, req: (v) => ["GET", `/dials/${v.dialId}`] },
  { name: "PATCH /dials/:id", owner: 200, req: (v) => ["PATCH", `/dials/${v.dialId}`, { title: "hijacked" }] },
  { name: "DELETE /dials/:id", owner: 204, req: (v) => ["DELETE", `/dials/${v.dialId}`] },
  { name: "POST /dials/:id/visit", owner: 200, req: (v) => ["POST", `/dials/${v.dialId}/visit`] },
  // Back to the site icon: for the owner it drops the stored picture, so the snapshot's picture check has something to protect.
  { name: "POST /dials/:id/thumbnail", owner: 200, req: (v) => ["POST", `/dials/${v.dialId}/thumbnail`, { source: "favicon" }] },
  { name: "DELETE /tokens/:id", owner: 204, req: (v) => ["DELETE", `/tokens/${v.tokenId}`] },
  { name: "GET /jobs/:id", owner: 200, req: (v) => ["GET", `/jobs/${v.jobId}`] },
  { name: "PATCH /groups/:id", owner: 200, req: (v) => ["PATCH", `/groups/${v.groupId}`, { name: "hijacked" }] },
  { name: "DELETE /groups/:id", owner: 204, req: (v) => ["DELETE", `/groups/${v.groupId}`] },
  { name: "PUT /groups/:id/password", owner: 200, req: (v) => ["PUT", `/groups/${v.groupId}/password`, { password: "abcd" }] },
  { name: "PUT /groups/:id/share", owner: 200, req: (v) => ["PUT", `/groups/${v.groupId}/share`, { enabled: true }] },
  // The owner's group has no password, so the owner gets 400 ("isn't locked"); a stranger must get 404, not 400.
  { name: "POST /groups/:id/unlock", owner: 400, req: (v) => ["POST", `/groups/${v.groupId}/unlock`, { password: "abcd" }] },
  { name: "PATCH /workspaces/:id", owner: 200, req: (v) => ["PATCH", `/workspaces/${v.workspaceId}`, { name: "hijacked" }] },
  { name: "DELETE /workspaces/:id", owner: 200, req: (v) => ["DELETE", `/workspaces/${v.workspaceId}`] },
  { name: "POST /workspaces/:id/activate", owner: 200, req: (v) => ["POST", `/workspaces/${v.workspaceId}/activate`] },
  { name: "GET /collections/:id", owner: 200, req: (v) => ["GET", `/collections/${v.collectionId}`] },
  { name: "PATCH /collections/:id", owner: 200, req: (v) => ["PATCH", `/collections/${v.collectionId}`, { name: "hijacked" }] },
  { name: "DELETE /collections/:id", owner: 204, req: (v) => ["DELETE", `/collections/${v.collectionId}`] },
  { name: "POST /collections/:id/items (add one of the caller's dials)", owner: 200, req: (v, mine) => ["POST", `/collections/${v.collectionId}/items`, { dialIds: [mine.dialId] }] },
  { name: "POST /collections/:id/items/remove", owner: 200, req: (v) => ["POST", `/collections/${v.collectionId}/items/remove`, { dialIds: [v.dialId] }] },
  // A restore point holds a whole library: reading one leaks it, restoring one overwrites the caller's library with it.
  { name: "GET /restore-points/:id", owner: 200, req: (v) => ["GET", `/restore-points/${v.restorePointId}`] },
  { name: "DELETE /restore-points/:id", owner: 204, req: (v) => ["DELETE", `/restore-points/${v.restorePointId}`] },
  { name: "POST /restore-points/:id/restore", owner: 200, req: (v) => ["POST", `/restore-points/${v.restorePointId}/restore`] },
  { name: "GET /ai/conversations/:id", owner: 200, req: (v) => ["GET", `/ai/conversations/${v.conversationId}`] },
  { name: "DELETE /ai/conversations/:id", owner: 204, req: (v) => ["DELETE", `/ai/conversations/${v.conversationId}`] },
];

describe("another user's rows", () => {
  for (const op of OPS) {
    it(`${op.name}: 404 for B and nothing changes, while the owner succeeds`, async () => {
      const a = await seed("A");
      const b = await seed("B");
      const before = await snapshot("A", a);

      const [method, path, body] = op.req(a, b);
      const foreign = await call("B", method, path, body);
      assert.equal(foreign.status, 404, `B: ${method} ${path} answered ${foreign.status}`);
      const after = await snapshot("A", a);
      assert.equal(after, before, "B's attempt changed A's rows: " + changedParts(before, after));

      const [m2, p2, b2] = op.req(a, a);
      const own = await call("A", m2, p2, b2);
      assert.equal(own.status, op.owner, `A: ${m2} ${p2} answered ${own.status}`);
    });
  }
});

describe("the snapshot itself", () => {
  // The cases above only prove something if the snapshot can see what a wrongly allowed request would change.
  it("notices a change to the stored picture, a token and a job", async () => {
    const a = await seed("A");
    const before = await snapshot("A", a);
    assert.equal(await snapshot("A", a), before, "the same state reads the same twice");

    await ds.runWithStore(ds.sharedMemoryStore(), () => thumbs.deleteImage(a.thumbKey));
    assert.match(changedParts(before, await snapshot("A", a)), /picture/);

    const st = ds.sharedMemoryStore();
    const afterPicture = await snapshot("A", a);
    await ds.apiTokens.remove(st, USER.A, a.tokenId);
    assert.match(changedParts(afterPicture, await snapshot("A", a)), /apiTokens|api_tokens|byUser/i);

    const afterToken = await snapshot("A", a);
    await st.update(ds.T.jobs, a.jobId, { status: "failed" });
    assert.match(changedParts(afterToken, await snapshot("A", a)), /jobs|byUser/i);
  });
});

describe("moving and bulk changes", () => {
  it("B cannot file their own dial into A's group", async () => {
    const a = await seed("A");
    const b = await seed("B");
    assert.equal((await call("B", "PATCH", `/dials/${b.dialId}`, { groupId: a.groupId })).status, 404);
    assert.equal((await call("B", "POST", "/dials/bulk-action", { ids: [b.dialId], action: "move", groupId: a.groupId })).status, 404);
    const [mine] = await ds.dials.byIds(ds.sharedMemoryStore(), USER.B, [b.dialId]);
    assert.equal(mine!.groupId, b.groupId);
    // The owner can file into their own group.
    assert.equal((await call("B", "PATCH", `/dials/${b.dialId}`, { groupId: b.groupId })).status, 200);
  });

  it("B cannot rehome their own group into A's workspace", async () => {
    const a = await seed("A");
    const b = await seed("B");
    assert.equal((await call("B", "PATCH", `/groups/${b.groupId}`, { workspaceId: a.workspaceId })).status, 404);
    const mine = await ds.groups.owned(ds.sharedMemoryStore(), USER.B, b.groupId);
    assert.equal(mine!.workspaceId, b.workspaceId);
  });

  it("B cannot put their own dial into A's collection, or take one out", async () => {
    const a = await seed("A");
    const b = await seed("B");
    const before = await snapshot("A", a);
    for (const action of ["add_to_collection", "remove_from_collection"] as const) {
      const r = await call("B", "POST", "/dials/bulk-action", { ids: [b.dialId], action, collectionId: a.collectionId });
      assert.equal(r.status, 404, action);
    }
    assert.equal(await snapshot("A", a), before);
    // Their own collection works.
    assert.equal((await call("B", "POST", "/dials/bulk-action", { ids: [b.dialId], action: "remove_from_collection", collectionId: b.collectionId })).status, 200);
  });

  it("B cannot reorder A's groups (the call is a no-op for ids that are not B's)", async () => {
    const a = await seed("A");
    const b = await seed("B");
    const b2 = await seed("B");
    const before = await snapshot("A", a);
    // A's group would get position 1 if the id were accepted (A's seeded position is 0).
    assert.equal((await call("B", "POST", "/groups/reorder", { ids: [b.groupId, a.groupId] })).status, 200);
    assert.equal(await snapshot("A", a), before);
    // The same call with B's own groups does reorder them.
    assert.equal((await call("B", "POST", "/groups/reorder", { ids: [b2.groupId, b.groupId] })).status, 200);
    assert.equal((await ds.groups.owned(ds.sharedMemoryStore(), USER.B, b.groupId))!.position, 1);
  });

  it("B's failed activate leaves B's active workspace one of B's own", async () => {
    const a = await seed("A");
    const b = await seed("B");
    assert.equal((await call("B", "POST", `/workspaces/${a.workspaceId}/activate`)).status, 404);
    const list = (await call("B", "GET", "/workspaces")).body;
    assert.ok(list.items.some((w: { id: string }) => w.id === list.activeId), "B's active workspace is not one of B's");
    assert.notEqual(list.activeId, a.workspaceId);
    assert.equal((await call("B", "POST", `/workspaces/${b.workspaceId}/activate`)).status, 200);
    assert.equal((await call("B", "GET", "/workspaces")).body.activeId, b.workspaceId);
  });

  for (const action of ["move", "delete", "pin", "add_to_collection"] as const) {
    it(`bulk ${action} with A's dial ids changes nothing for B (affected 0)`, async () => {
      const a = await seed("A");
      const b = await seed("B");
      const before = await snapshot("A", a);
      const r = await call("B", "POST", "/dials/bulk-action", { ids: [a.dialId], action, groupId: b.groupId, collectionId: b.collectionId });
      assert.deepEqual([r.status, r.body.affected], [200, 0]);
      assert.equal(await snapshot("A", a), before);
      // Same call on B's own dial does apply.
      const own = await call("B", "POST", "/dials/bulk-action", { ids: [b.dialId], action, groupId: b.groupId, collectionId: b.collectionId });
      assert.deepEqual([own.status, own.body.affected], [200, 1]);
    });
  }
});

describe("routes that take more than one id", () => {
  it("POST /dials/:id/refresh: 404 for B and nothing changes (the owner's refresh reaches out to the site, so it is not run here)", async () => {
    const a = await seed("A");
    await seed("B");
    const before = await snapshot("A", a);
    assert.equal((await call("B", "POST", `/dials/${a.dialId}/refresh`)).status, 404);
    assert.equal(await snapshot("A", a), before);
  });

  it("POST /dials/reorder: a group that is not B's is 404 and nothing moves; A's dial ids are skipped", async () => {
    const a = await seed("A");
    const b = await seed("B");
    const before = await snapshot("A", a);
    const intoA = await call("B", "POST", "/dials/reorder", { ids: [b.dialId], groupId: a.groupId });
    assert.equal(intoA.status, 404);
    assert.equal((await ds.dials.byIds(ds.sharedMemoryStore(), USER.B, [b.dialId]))[0]!.groupId, b.groupId, "B's dial was moved into A's group");
    // A's dial id in B's own call is ignored, and A's dial does not move into B's group.
    const withA = await call("B", "POST", "/dials/reorder", { ids: [a.dialId, b.dialId], groupId: b.groupId });
    assert.equal(withA.status, 200);
    assert.equal(await snapshot("A", a), before, "B's call changed A's dial");
    // The owner's own call works: B's dial takes position 0 (A's dial was skipped without using up a place).
    assert.equal((await ds.dials.byIds(ds.sharedMemoryStore(), USER.B, [b.dialId]))[0]!.position, 0);
  });

  it("POST /dials/merge: B can neither keep A's dial nor merge it away", async () => {
    const a = await seed("A");
    const b = await seed("B");
    const before = await snapshot("A", a);
    assert.equal((await call("B", "POST", "/dials/merge", { keepId: a.dialId, mergeIds: [b.dialId] })).status, 404);
    assert.equal((await ds.dials.byIds(ds.sharedMemoryStore(), USER.B, [b.dialId])).length, 1, "B's dial was merged into A's");
    // A's id in the merge list is not B's to merge: the call answers with B's dial and A's dial is still there.
    const r = await call("B", "POST", "/dials/merge", { keepId: b.dialId, mergeIds: [a.dialId] });
    assert.equal(r.status, 200);
    assert.equal(await snapshot("A", a), before, "B's call merged A's dial away");
    // The owner merges two of their own.
    const st = ds.sharedMemoryStore();
    const extra = await ds.dials.create(st, USER.A, { url: `https://${a.tag}-extra.example.test/`, normalizedUrl: `${a.tag}-extra.example.test/`, title: "extra", domain: `${a.tag}-extra.example.test`, position: 1, groupId: a.groupId });
    assert.equal((await call("A", "POST", "/dials/merge", { keepId: a.dialId, mergeIds: [extra.id] })).status, 200);
    assert.equal((await ds.dials.byIds(st, USER.A, [extra.id])).length, 0);
  });

  it("DELETE /tokens/:id: A cannot revoke B's token, and B still gets in", async () => {
    const b = await seed("B");
    assert.equal((await call("A", "DELETE", `/tokens/${b.tokenId}`)).status, 404);
    assert.equal((await ds.apiTokens.list(ds.sharedMemoryStore(), USER.B)).some((t) => t.id === b.tokenId), true);
    assert.equal((await call("B", "GET", "/me")).status, 200);
  });
});

describe("lists", () => {
  it("never mix the two users' rows", async () => {
    const a = await seed("A");
    const b = await seed("B");
    const LISTS = ["/dials", "/groups?all=true", "/workspaces", "/collections"];
    for (const path of LISTS) {
      const forA = JSON.stringify((await call("A", "GET", path)).body);
      const forB = JSON.stringify((await call("B", "GET", path)).body);
      assert.ok(forA.includes(a.tag), `A's ${path} lacks A's own rows`);
      assert.ok(forB.includes(b.tag), `B's ${path} lacks B's own rows`);
      assert.ok(!forA.includes("zz-b-private"), `A's ${path} shows B's rows`);
      assert.ok(!forB.includes("zz-a-private"), `B's ${path} shows A's rows`);
    }
  });
});

describe("Origin check", () => {
  const appOrigin = () => base.replace(/\/api$/, "");
  const hasGroup = async (name: string) => JSON.stringify((await call("A", "GET", "/groups?all=true")).body).includes(name);

  it("refuses a non-Bearer write from a foreign Origin and creates nothing", async () => {
    const name = "zz-origin-foreign";
    const r = await call("A", "POST", "/groups", { name }, { origin: "https://evil.example.test" });
    assert.deepEqual([r.status, r.body.error], [403, "Cross-origin request refused"]);
    assert.equal(await hasGroup(name), false);
  });

  it("allows a non-Bearer write from the app's own Origin, and from no Origin", async () => {
    assert.equal((await call("A", "POST", "/groups", { name: "zz-origin-own" }, { origin: appOrigin() })).status, 201);
    assert.equal((await call("A", "POST", "/groups", { name: "zz-origin-none" })).status, 201);
  });

  it("does not block reads from a foreign Origin (the extension reads cross-origin)", async () => {
    assert.equal((await call("A", "GET", "/me", undefined, { origin: "https://evil.example.test" })).status, 200);
  });

  it("when APP_HOST is set, only the configured hosts count as the app's own", async () => {
    const was = process.env["APP_HOST"];
    process.env["APP_HOST"] = "cove.example.test:443";
    try {
      const own = await call("A", "POST", "/groups", { name: "zz-origin-configured" }, { origin: "https://cove.example.test" });
      assert.equal(own.status, 201);
      // The request's own Host no longer matters once a host is configured.
      assert.equal((await call("A", "POST", "/groups", { name: "zz-origin-host" }, { origin: appOrigin() })).status, 403);
      assert.equal((await call("A", "POST", "/groups", { name: "zz-origin-evil" }, { origin: "https://evil.example.test" })).status, 403);
    } finally {
      process.env["APP_HOST"] = was;
    }
  });

  it("does not apply to token writes (the extension and desktop app send their own Origin)", async () => {
    const r = await call("B", "POST", "/groups", { name: "zz-origin-token" }, { origin: "chrome-extension://abcdefgh" });
    assert.equal(r.status, 201);
  });
});

describe("bad tokens", () => {
  it("an unknown cove_ token is 401 and never falls back to the dev user", async () => {
    const r = await call("A", "GET", "/me", undefined, { authorization: "Bearer cove_" + "x".repeat(40) });
    assert.deepEqual([r.status, r.body.email], [401, undefined]);
  });
});

describe("the Vault", () => {
  const PATHS = ["/vault/users", "/vault/bookmarks", "/vault/audit"];

  it("is a plain 404 for users who are not superadmins", async () => {
    for (const who of ["A", "B"] as const) {
      for (const p of PATHS) {
        const r = await call(who, "GET", p);
        assert.deepEqual([r.status, r.body], [404, { error: "Not found" }], `${who} ${p}`);
      }
    }
  });

  it("opens for a listed superadmin and stays 404 for everyone else", async () => {
    const was = process.env["COVE_SUPERADMIN_EMAILS"];
    process.env["COVE_SUPERADMIN_EMAILS"] = "dev@localhost";
    try {
      for (const p of PATHS) assert.equal((await call("A", "GET", p)).status, 200, `A ${p}`);
      for (const p of PATHS) assert.equal((await call("B", "GET", p)).status, 404, `B ${p}`);
    } finally {
      process.env["COVE_SUPERADMIN_EMAILS"] = was;
    }
  });
});

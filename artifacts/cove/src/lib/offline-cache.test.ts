import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { isNetworkError, isOfflineQuery, restoreSnapshot, saveSnapshot, startPersisting, type Snapshot, type SnapshotStore } from "./offline-cache";

function memoryStore(initial?: Snapshot): SnapshotStore & { value?: Snapshot; sets: number } {
  const s: SnapshotStore & { value?: Snapshot; sets: number } = {
    value: initial,
    sets: 0,
    async get() { return s.value; },
    async set(v) { s.value = v; s.sets++; },
    async clear() { s.value = undefined; },
  };
  return s;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const me = { email: "dev@localhost", name: "Dev" };

describe("locked groups", () => {
  it("never stores a query made with an unlock token: it holds an unlocked group's links, and the key holds the token", async () => {
    assert.equal(isOfflineQuery(["/api/dials", { groupId: "g1", unlockToken: "secret" }]), false);
    assert.equal(isOfflineQuery(["/api/dials", { groupId: "g1" }]), true);
    const qc = new QueryClient();
    qc.setQueryData(["/api/me"], me);
    qc.setQueryData(["/api/dials", { groupId: "g1" }], [{ id: "open" }]);
    qc.setQueryData(["/api/dials", { groupId: "g2", unlockToken: "secret" }], [{ id: "private" }]);
    const store = memoryStore();
    await saveSnapshot(qc, store, () => 1);
    assert.doesNotMatch(JSON.stringify(store.value), /private|secret/);
    assert.match(JSON.stringify(store.value), /open/);
  });
});

describe("isOfflineQuery", () => {
  it("keeps the user's own data", () => {
    for (const key of [["/api/me"], ["/api/dials", { q: "x" }], ["/api/dials/abc"], ["/api/groups"], ["/api/collections/suggestions"], ["/api/library/summary"], ["/api/settings"]]) {
      assert.equal(isOfflineQuery(key), true, JSON.stringify(key));
    }
  });
  it("leaves out the Vault, tokens, the assistant, history and anything unknown", () => {
    for (const key of [["/api/vault/overview"], ["/api/vault/users/1"], ["/api/tokens"], ["/api/ai/conversations"], ["/api/search/history"], ["/api/search/index"], ["/api/export"], ["/api/dialsX"], ["/api/mebibyte"], [], [42]]) {
      assert.equal(isOfflineQuery(key), false, JSON.stringify(key));
    }
  });
});

describe("saveSnapshot", () => {
  it("saves nothing until it knows whose data it is", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["/api/dials"], [{ id: "1" }]);
    const store = memoryStore();
    assert.equal(await saveSnapshot(qc, store, () => 5), false);
    assert.equal(store.value, undefined);
  });

  it("saves the allow-listed successful queries under the owner's email, and nothing else", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["/api/me"], me);
    qc.setQueryData(["/api/dials"], [{ id: "1" }]);
    qc.setQueryData(["/api/vault/overview"], { users: 3 });
    qc.setQueryData(["/api/tokens"], [{ id: "t" }]);
    await qc.fetchQuery({ queryKey: ["/api/groups"], queryFn: () => Promise.reject(new Error("boom")), retry: false }).catch(() => undefined);
    const store = memoryStore();
    assert.equal(await saveSnapshot(qc, store, () => 5), true);
    assert.equal(store.value?.email, "dev@localhost");
    assert.equal(store.value?.savedAt, 5);
    assert.deepEqual(store.value?.state.queries.map((q) => q.queryKey[0]).sort(), ["/api/dials", "/api/me"]);
  });
});

describe("saveSnapshot keeps what earlier sessions saved", () => {
  const DAY = 24 * 3600 * 1000;
  // Everything the session loaded was loaded at `at` (the time is simulated, so the entries' own dates are set too).
  async function saved(build: (set: (key: unknown[], data: unknown) => void) => void, store: ReturnType<typeof memoryStore>, at: number, email = "dev@localhost") {
    const qc = new QueryClient();
    const set = (key: unknown[], data: unknown) => { qc.setQueryData(key, data, { updatedAt: at }); };
    set(["/api/me"], { ...me, email });
    build(set);
    await saveSnapshot(qc, store, () => at);
  }
  const keysOf = (store: ReturnType<typeof memoryStore>) => store.value?.state.queries.map((q) => JSON.stringify(q.queryKey)).sort();

  it("a session that did not open the library does not erase it from the copy", async () => {
    const store = memoryStore();
    await saved((set) => { set(["/api/dials"], [{ id: "1" }]); set(["/api/groups"], [{ id: "g-old" }]); }, store, 1000);
    await saved((set) => set(["/api/groups"], [{ id: "g-new" }]), store, 2000);
    assert.deepEqual(keysOf(store), ['["/api/dials"]', '["/api/groups"]', '["/api/me"]']);
    const groups = store.value?.state.queries.find((q) => q.queryKey[0] === "/api/groups");
    assert.deepEqual(groups?.state.data, [{ id: "g-new" }], "this session's answer wins");
  });

  it("never carries one person's data into another's copy", async () => {
    const store = memoryStore();
    await saved((set) => set(["/api/dials"], [{ id: "mine" }]), store, 1000, "a@b.test");
    await saved((set) => set(["/api/groups"], []), store, 2000, "c@d.test");
    assert.deepEqual(keysOf(store), ['["/api/groups"]', '["/api/me"]']);
    assert.equal(store.value?.email, "c@d.test");
  });

  it("lets an entry go once it is older than the limit, even though the copy itself keeps being saved", async () => {
    const store = memoryStore();
    await saved((set) => set(["/api/dials"], [{ id: "1" }]), store, 1000);
    await saved((set) => set(["/api/groups"], []), store, 1000 + 6 * DAY); // /api/dials is 6 days old: kept
    assert.ok(keysOf(store)?.includes('["/api/dials"]'));
    await saved((set) => set(["/api/groups"], []), store, 1000 + 8 * DAY); // 8 days old: gone
    assert.ok(!keysOf(store)?.includes('["/api/dials"]'));
  });

  it("restores only the entries that are still inside the limit", async () => {
    const store = memoryStore();
    await saved((set) => set(["/api/dials"], [{ id: "1" }]), store, 1000);
    await saved((set) => set(["/api/groups"], []), store, 1000 + 6 * DAY);
    const qc = new QueryClient();
    assert.equal(await restoreSnapshot(qc, store, () => 1000 + 6 * DAY + 2 * DAY, 7 * DAY), true);
    assert.equal(qc.getQueryData(["/api/dials"]), undefined, "that entry is 8 days old now");
    assert.deepEqual(qc.getQueryData(["/api/groups"]), []);
  });
});

describe("stopping", () => {
  it("keeps a save that is already under way from writing after it, so a delete made right after stopping is not undone", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["/api/me"], me);
    let release!: () => void;
    const slowRead = new Promise<void>((r) => { release = r; });
    const store = memoryStore();
    const get = store.get;
    store.get = async () => { await slowRead; return get(); };
    const stop = startPersisting(qc, store, { delay: 5 });
    qc.setQueryData(["/api/dials"], [{ id: "old" }]); // starts the timer; the save then waits on the read
    await wait(40);
    stop();
    release();
    await wait(30);
    assert.equal(store.sets, 0, "the save that was under way wrote after it was stopped");
  });
});

describe("restoreSnapshot", () => {
  it("puts the saved data back into a fresh client", async () => {
    const a = new QueryClient();
    a.setQueryData(["/api/me"], me);
    a.setQueryData(["/api/dials"], [{ id: "1" }]);
    const store = memoryStore();
    await saveSnapshot(a, store, () => 1000);
    const b = new QueryClient();
    assert.equal(await restoreSnapshot(b, store, () => 2000), true);
    assert.deepEqual(b.getQueryData(["/api/me"]), me);
    assert.deepEqual(b.getQueryData(["/api/dials"]), [{ id: "1" }]);
  });

  it("restores nothing from an empty store, an old snapshot (which it deletes), another version, or a broken store", async () => {
    const qc = new QueryClient();
    assert.equal(await restoreSnapshot(qc, memoryStore(), () => 1), false);

    const old: Snapshot = { v: 1, savedAt: 0, email: "a@b.test", state: { mutations: [], queries: [] } };
    const store = memoryStore(old);
    assert.equal(await restoreSnapshot(qc, store, () => 8 * 24 * 3600 * 1000), false);
    assert.equal(store.value, undefined, "an expired snapshot is deleted");

    const other = memoryStore({ ...old, v: 2 as never, savedAt: 10 });
    assert.equal(await restoreSnapshot(qc, other, () => 11), false);

    const broken: SnapshotStore = { get: () => Promise.reject(new Error("idb")), set: async () => undefined, clear: async () => undefined };
    assert.equal(await restoreSnapshot(qc, broken, () => 1), false);
  });
});

describe("startPersisting", () => {
  it("saves once, shortly after the last successful query", async () => {
    const qc = new QueryClient();
    const store = memoryStore();
    const stop = startPersisting(qc, store, { delay: 15 });
    qc.setQueryData(["/api/me"], me);
    await qc.fetchQuery({ queryKey: ["/api/dials"], queryFn: async () => [{ id: "1" }] });
    await qc.fetchQuery({ queryKey: ["/api/groups"], queryFn: async () => [] });
    assert.equal(store.sets, 0, "not yet");
    await wait(60);
    assert.equal(store.sets, 1);
    assert.equal(store.value?.state.queries.length, 3);
    stop();
  });

  it("does not save when a snapshot is restored, so old data never gets a fresh date", async () => {
    const a = new QueryClient();
    a.setQueryData(["/api/me"], me);
    const store = memoryStore();
    await saveSnapshot(a, store, () => 1);
    const qc = new QueryClient();
    // The case that matters: /api/me already exists, failed on the network, and the restore replaces its state.
    await qc.fetchQuery({ queryKey: ["/api/me"], queryFn: () => Promise.reject(new TypeError("Failed to fetch")), retry: false }).catch(() => undefined);
    const stop = startPersisting(qc, store, { delay: 10, now: () => 99 });
    await restoreSnapshot(qc, store, () => 2);
    assert.deepEqual(qc.getQueryData(["/api/me"]), me, "the failed query now has the restored data");
    await wait(50);
    assert.equal(store.value?.savedAt, 1);
    assert.equal(store.sets, 1);
    stop();
  });
});

describe("isNetworkError", () => {
  it("is true for a failed fetch and false for everything the server answered", () => {
    assert.equal(isNetworkError(new TypeError("Failed to fetch")), true);
    assert.equal(isNetworkError(new TypeError("NetworkError when attempting to fetch resource.")), true);
    assert.equal(isNetworkError(new TypeError("customFetch: GET requests cannot have a body.")), false);
    assert.equal(isNetworkError(Object.assign(new Error("HTTP 401"), { status: 401 })), false);
    assert.equal(isNetworkError(new Error("nope")), false);
    assert.equal(isNetworkError(undefined), false);
  });
});

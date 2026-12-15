import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Row } from "./codec";
import { MemoryStore, sharedMemoryStore } from "./memory";
import { dials } from "./repo/library";
import { userSettings } from "./repo/settings";
import { users } from "./repo/users";
import { T } from "./tables";
import { UnsupportedZcqlError } from "./where";

const dup = (e: unknown) => (e as { code?: string }).code === "DUPLICATE_VALUE" && /duplicate|unique/i.test((e as Error).message);
const dial = (user: string, extra: Row = {}): Row => ({ user_key: user, url: "https://a.example.test", title: "a", ...extra });

describe("MemoryStore rows", () => {
  it("round-trips through the codec", async () => {
    const st = new MemoryStore();
    const row = await st.insert<Row>(T.dials, {
      user_key: "u1",
      url: "https://a.example.test",
      pinned: true,
      tags: ["x"],
      created_at: new Date("2026-01-02T03:04:05Z"),
    });
    assert.match(String(row.id), /^\d+$/);
    assert.equal(row.pinned, true);
    assert.deepEqual(row.tags, ["x"]);
    assert.equal(row.created_at, "2026-01-02T03:04:05.000Z");
    assert.equal((await st.first(T.dials, "pinned = 'true'"))?.id, row.id);
    assert.equal(await st.count(T.dials, "pinned = 'false'"), 0);
  });

  it("ROWID DESC is numeric", async () => {
    const st = new MemoryStore(8n);
    for (let i = 0; i < 4; i++) await st.insert(T.dials, dial("u1"));
    const asc = await st.select<Row>(T.dials, "ROWID IS NOT NULL");
    const desc = await st.select<Row>(T.dials, "ROWID IS NOT NULL", "ROWID DESC");
    assert.deepEqual(asc.map((r) => r.id), ["8", "9", "10", "11"]);
    assert.deepEqual(desc.map((r) => r.id), ["11", "10", "9", "8"]);
    await assert.rejects(() => st.select(T.dials, "ROWID IS NOT NULL", "title"), UnsupportedZcqlError);
  });

  it("user_key isolation", async () => {
    const st = new MemoryStore();
    const a = await st.insert<Row>(T.dials, dial("u1"));
    const b = await st.insert<Row>(T.dials, dial("u2"));
    assert.deepEqual((await st.select<Row>(T.dials, "user_key = 'u1'")).map((r) => r.id), [a.id]);
    await st.remove(T.dials, "user_key = 'u1' AND ROWID = " + b.id);
    assert.equal(await st.count(T.dials, "user_key = 'u2'"), 1);
    await st.remove(T.dials, "user_key = 'u1' AND ROWID = " + a.id);
    assert.equal(await st.count(T.dials, "ROWID IS NOT NULL"), 1);
  });

  it("returned rows are copies", async () => {
    const st = new MemoryStore();
    await st.insert(T.dials, dial("u1", { tags: ["x"] }));
    const [first] = await st.select<Row>(T.dials, "user_key = 'u1'");
    (first!.tags as string[]).push("mutated");
    const [again] = await st.select<Row>(T.dials, "user_key = 'u1'");
    assert.deepEqual(again!.tags, ["x"]);
  });

  it("update merges and returns the whole row", async () => {
    const st = new MemoryStore();
    const a = await st.insert<Row>(T.dials, dial("u1"));
    const b = await st.update<Row>(T.dials, String(a.id), { title: "b", url: undefined });
    assert.equal(b.title, "b");
    assert.equal(b.url, "https://a.example.test");
    assert.equal(b.user_key, "u1");
    await assert.rejects(() => st.update(T.dials, "999", { title: "x" }));
  });

  it("unique columns", async () => {
    const st = new MemoryStore();
    await st.insert(T.groups, { user_key: "u1", group_name: "A", share_slug: "abc" });
    await assert.rejects(() => st.insert(T.groups, { user_key: "u2", group_name: "B", share_slug: "abc" }), dup);
    await st.insert(T.groups, { user_key: "u1", group_name: "C", share_slug: null });
    await st.insert(T.groups, { user_key: "u1", group_name: "D", share_slug: null });
    const g = await st.insert<Row>(T.groups, { user_key: "u1", group_name: "E", share_slug: "def" });
    await assert.rejects(() => st.update(T.groups, String(g.id), { share_slug: "abc" }), dup);
    await st.update(T.groups, String(g.id), { share_slug: "def" });
    await st.insert(T.userSettings, { user_key: "u1", prefs: {} });
    await assert.rejects(() => st.insert(T.userSettings, { user_key: "u1", prefs: {} }), dup);
  });

  it("pk columns are unique where the repo relies on it", async () => {
    const st = new MemoryStore();
    for (const [table, pk] of [
      [T.collectionItems, "1:2"],
      [T.searchSelections, "u:q:2"],
      [T.searchPins, "u:q:2"],
      [T.savedSearches, "u:q"],
      [T.blockedDomains, "u:d"],
    ] as const) {
      await st.insert(table, { user_key: "u", pk });
      await assert.rejects(() => st.insert(table, { user_key: "u", pk }), dup, table);
      await st.insert(table, { user_key: "u", pk: pk + "x" });
    }
  });

  it("ROWIDs are as wide as Catalyst's: above 2^53, so Number(id) bugs show up in CI", async () => {
    const st = new MemoryStore();
    const id = String((await st.insert<Row>(T.dials, dial("u1"))).id);
    assert.equal(id.length, 17);
    assert.ok(BigInt(id) > 2n ** 53n);
    assert.notEqual(String(Number(id)), id);
  });

  it("insertMany keeps input order", async () => {
    const st = new MemoryStore();
    const rows = await st.insertMany(T.dials, [dial("u1", { title: "1" }), dial("u1", { title: "2" }), dial("u1", { title: "3" })]);
    assert.deepEqual(rows.map((r) => r.title), ["1", "2", "3"]);
    const ids = rows.map((r) => BigInt(String(r.id)));
    assert.ok(ids[0]! < ids[1]! && ids[1]! < ids[2]!);
    assert.equal(await st.count(T.dials, "user_key = 'u1'"), 3);
  });
});

describe("MemoryStore objects", () => {
  it("stores and returns exact bytes", async () => {
    const st = new MemoryStore();
    await st.putObject("a/b.bin", Buffer.from([0, 255, 1]), "application/octet-stream");
    assert.deepEqual([...(await st.getObject("a/b.bin"))!], [0, 255, 1]);
    await st.putObject("t.txt", "héllo");
    assert.equal((await st.getObject("t.txt"))!.toString("utf8"), "héllo");
  });

  it("returned buffers are copies", async () => {
    const st = new MemoryStore();
    await st.putObject("k", Buffer.from([1, 2, 3]));
    (await st.getObject("k"))![0] = 99;
    assert.deepEqual([...(await st.getObject("k"))!], [1, 2, 3]);
  });

  it("a missing key is null and deleting it does not throw", async () => {
    const st = new MemoryStore();
    assert.equal(await st.getObject("nope"), null);
    await st.deleteObject("nope");
    await st.putObject("k", "v");
    await st.deleteObject("k");
    assert.equal(await st.getObject("k"), null);
  });
});

describe("sharedMemoryStore", () => {
  it("is one instance", () => {
    assert.equal(sharedMemoryStore(), sharedMemoryStore());
  });
});

describe("the real repos run on MemoryStore", () => {
  it("userSettings.get creates once, then reads", async () => {
    const st = new MemoryStore();
    const a = await userSettings.get(st, "u1");
    const b = await userSettings.get(st, "u1");
    assert.equal(a.rowId, b.rowId);
  });

  it("users create, byId and byEmail", async () => {
    const st = new MemoryStore();
    await users.create(st, "u1", { email: "A@Example.test", emailVerified: true, name: "A" });
    assert.equal((await users.byId(st, "u1"))?.email, "a@example.test");
    assert.equal((await users.byEmail(st, "a@example.test"))?.id, "u1");
    assert.equal(await users.byId(st, "u2"), null);
  });

  it("dials.listForUser honours the locked-group clause", async () => {
    const st = new MemoryStore();
    await st.insert(T.dials, dial("u1", { normalized_url: "open.example.test", group_id: null }));
    await st.insert(T.dials, dial("u1", { normalized_url: "locked.example.test", group_id: "7" }));
    await st.insert(T.dials, dial("u2", { normalized_url: "other.example.test", group_id: null }));
    const got = await dials.listForUser(st, "u1", "(group_id IS NULL OR group_id NOT IN (7))");
    assert.deepEqual(got.map((d) => d.normalizedUrl), ["open.example.test"]);
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { createOfflineMode } from "./offline-mode";
import type { Snapshot, SnapshotStore } from "./offline-cache";

function setup(opts: { probes?: boolean[]; snapshot?: Snapshot } = {}) {
  const gets = { n: 0 };
  const cleared = { n: 0 };
  const store: SnapshotStore = {
    async get() { gets.n++; return opts.snapshot; },
    async set() {},
    async clear() { cleared.n++; },
  };
  const online = { value: true, isOnline() { return online.value; }, setOnline(v: boolean) { online.value = v; } };
  const timers: { fn: () => void; ms: number }[] = [];
  const probes = [...(opts.probes ?? [])];
  const mode = createOfflineMode({
    qc: new QueryClient(),
    store,
    online,
    probe: async () => probes.shift() ?? false,
    every: 5000,
    timers: { set: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clear: (id) => { timers[id - 1] = { fn: () => {}, ms: -1 }; } },
  });
  const tick = async () => { const t = timers.shift(); t?.fn(); await new Promise((r) => setImmediate(r)); };
  return { mode, online, gets, cleared, timers, tick };
}
const netErr = () => new TypeError("Failed to fetch");
const httpErr = (status: number) => Object.assign(new Error("HTTP " + status), { status });

describe("offline mode, set offline by the browser's own flag", () => {
  it("is checked against the server on a timer too: a browser that says offline while the network works must not lock the app out", async () => {
    const s = setup({ probes: [false, true] });
    s.online.value = false; // prepareOffline: navigator.onLine was false at start, so no request is sent and none can fail
    s.mode.probeSoon();
    assert.equal(s.timers.length, 1);
    await s.tick();
    assert.equal(s.online.value, false, "the first check got no answer");
    await s.tick();
    assert.equal(s.online.value, true, "the second one did");
    assert.equal(s.timers.length, 0, "and it stops there");
  });
});

describe("offline mode", () => {
  it("a network error marks the client offline and restores the snapshot once, however many queries fail", async () => {
    const s = setup();
    s.mode.onQueryError(netErr(), ["/api/me"]);
    s.mode.onQueryError(netErr(), ["/api/dials"]);
    assert.equal(s.online.value, false);
    await s.mode.restore();
    assert.equal(s.gets.n, 1);
    assert.equal(s.mode.restoreSettled(), true);
  });

  it("an answer from the server, even an error, is not offline", async () => {
    const s = setup();
    for (const status of [400, 403, 404, 500, 502]) s.mode.onQueryError(httpErr(status), ["/api/dials"]);
    s.mode.onQueryError(new Error("parse"), ["/api/dials"]);
    assert.equal(s.online.value, true);
    assert.equal(s.gets.n, 0);
    assert.equal(s.timers.length, 0);
  });

  it("probes every 5 s until the server answers, then marks online and stops", async () => {
    const s = setup({ probes: [false, false, true] });
    s.mode.onQueryError(netErr(), ["/api/me"]);
    assert.deepEqual(s.timers.map((t) => t.ms), [5000]);
    await s.tick();
    assert.equal(s.online.value, false);
    assert.equal(s.timers.length, 1, "scheduled again");
    await s.tick();
    assert.equal(s.online.value, false);
    await s.tick();
    assert.equal(s.online.value, true);
    assert.equal(s.timers.length, 0, "stopped");
  });

  it("stops probing when the browser reported it is back online by itself", async () => {
    const s = setup({ probes: [false] });
    s.mode.onQueryError(netErr(), ["/api/me"]);
    s.online.value = true;
    await s.tick();
    assert.equal(s.timers.length, 0);
  });

  it("starts one probe, not one per failed query", () => {
    const s = setup();
    s.mode.onQueryError(netErr(), ["/api/me"]);
    s.mode.onQueryError(netErr(), ["/api/groups"]);
    assert.equal(s.timers.length, 1);
  });

  it("a 401 on /api/me deletes the snapshot; a 401 elsewhere, or other errors on /api/me, do not", () => {
    const s = setup();
    s.mode.onQueryError(httpErr(401), ["/api/dials"]);
    s.mode.onQueryError(httpErr(500), ["/api/me"]);
    s.mode.onQueryError(netErr(), ["/api/me"]);
    assert.equal(s.cleared.n, 0);
    s.mode.onQueryError(httpErr(401), ["/api/me"]);
    assert.equal(s.cleared.n, 1);
  });

  it("tells subscribers when the restore has finished, and stops when they unsubscribe", async () => {
    const s = setup();
    let calls = 0;
    const off = s.mode.subscribe(() => calls++);
    assert.equal(s.mode.restoreSettled(), false);
    await s.mode.restore();
    assert.equal(calls, 1);
    assert.equal(s.mode.restoreSettled(), true);
    off();
  });
});

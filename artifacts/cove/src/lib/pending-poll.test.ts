import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GIVE_UP_MS, POLL_MS, pendingPoller } from "./pending-poll";

type Data = { id: string; updatedAt: string; status: "pending" | "processing" | "done" };
type Q = { queryHash: string; state: { data: Data | undefined; status: "pending" | "success" | "error"; error?: unknown } };

const keyOf = (d: Data | undefined) => (d && d.status !== "done" ? `${d.id}:${d.updatedAt}:${d.status}` : null);
const q = (data: Data | undefined, status: Q["state"]["status"] = "success", queryHash = "dial-1", error?: unknown): Q => ({ queryHash, state: { data, status, error } });
const failed = (error: unknown) => q(stuck, "error", "dial-1", error);
const stuck: Data = { id: "1", updatedAt: "2026-01-01T00:00:00Z", status: "processing" };

function clock() {
  let t = 1_000_000;
  return { now: () => t, tick: (ms: number) => { t += ms; } };
}

describe("pendingPoller", () => {
  it("asks again every few seconds while something is being fetched, and stops when nothing is", () => {
    const c = clock();
    const poll = pendingPoller(keyOf, c.now);
    assert.equal(poll(q(stuck)), POLL_MS);
    assert.equal(poll(q({ ...stuck, status: "done" })), false);
    assert.equal(poll(q(undefined, "pending")), false);
  });

  it("stops when the link is gone: deleted elsewhere, it answers 404 (or 410) every time", () => {
    const c = clock();
    const poll = pendingPoller(keyOf, c.now);
    assert.equal(poll(q(stuck)), POLL_MS);
    assert.equal(poll(failed({ status: 404 })), false);
    assert.equal(poll(q(stuck)), POLL_MS, "a later good read polls again");
    assert.equal(poll(failed({ status: 410 })), false);
  });

  it("keeps asking through a failed read that says nothing about the link: a 503, a dropped connection, a laptop waking up", () => {
    const c = clock();
    const poll = pendingPoller(keyOf, c.now);
    assert.equal(poll(failed({ status: 503 })), POLL_MS);
    assert.equal(poll(failed({ status: 401 })), POLL_MS);
    assert.equal(poll(failed(new TypeError("Failed to fetch"))), POLL_MS);
    assert.equal(poll(failed(null)), POLL_MS);
    c.tick(GIVE_UP_MS + 1);
    assert.equal(poll(failed({ status: 503 })), false, "still bounded by the allowance");
  });

  it("gives up when the same state has been seen for the whole allowance: the server's background work died", () => {
    const c = clock();
    const poll = pendingPoller(keyOf, c.now);
    assert.equal(poll(q(stuck)), POLL_MS);
    c.tick(GIVE_UP_MS - 1);
    assert.equal(poll(q(stuck)), POLL_MS);
    c.tick(2);
    assert.equal(poll(q(stuck)), false);
    c.tick(60_000);
    assert.equal(poll(q(stuck)), false, "it does not start again by itself");
  });

  it("starts the allowance again when the server moves the link on (pending to processing), or a new Refresh begins", () => {
    const c = clock();
    const poll = pendingPoller(keyOf, c.now);
    poll(q({ ...stuck, status: "pending" }));
    c.tick(GIVE_UP_MS - 1_000);
    assert.equal(poll(q(stuck)), POLL_MS, "a different state is progress");
    c.tick(GIVE_UP_MS + 1_000);
    assert.equal(poll(q(stuck)), false, "stuck on that state");
    assert.equal(poll(q({ ...stuck, updatedAt: "2026-01-01T00:10:00Z" })), POLL_MS, "a new Refresh wrote the link again");
  });

  it("starts the allowance again once the link was finished and is fetched again", () => {
    const c = clock();
    const poll = pendingPoller(keyOf, c.now);
    poll(q(stuck));
    c.tick(GIVE_UP_MS + 1);
    assert.equal(poll(q(stuck)), false);
    assert.equal(poll(q({ ...stuck, status: "done" })), false);
    assert.equal(poll(q(stuck)), POLL_MS);
  });

  it("keeps a separate allowance for each query", () => {
    const c = clock();
    const poll = pendingPoller(keyOf, c.now);
    poll(q(stuck, "success", "dial-1"));
    c.tick(GIVE_UP_MS + 1);
    assert.equal(poll(q(stuck, "success", "dial-1")), false);
    assert.equal(poll(q({ ...stuck, id: "2" }, "success", "dial-2")), POLL_MS);
  });
});

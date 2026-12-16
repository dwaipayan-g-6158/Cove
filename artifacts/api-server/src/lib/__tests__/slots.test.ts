import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createSlots } from "../slots";

const tick = () => new Promise<void>((r) => setImmediate(r));

describe("slots", () => {
  it("hands out up to max slots at once and queues the rest in order", async () => {
    const slots = createSlots(2);
    assert.equal(await slots.acquire(), true);
    assert.equal(await slots.acquire(), true);
    assert.equal(slots.active, 2);
    const order: string[] = [];
    const a = slots.acquire().then((ok) => order.push("a" + ok));
    const b = slots.acquire().then((ok) => order.push("b" + ok));
    await tick();
    assert.deepEqual(order, []);
    assert.equal(slots.waiting, 2);
    slots.release();
    await a;
    assert.deepEqual(order, ["atrue"]);
    slots.release();
    await b;
    assert.deepEqual(order, ["atrue", "btrue"]);
    assert.equal(slots.active, 2);
    slots.release();
    slots.release();
    assert.equal(slots.active, 0);
  });

  it("an aborted waiter gives up: it resolves false, leaves the queue, and the next freed slot goes to the next waiter", async () => {
    const slots = createSlots(1);
    await slots.acquire();
    const gone = new AbortController();
    const first = slots.acquire(gone.signal);
    const second = slots.acquire();
    assert.equal(slots.waiting, 2);
    gone.abort();
    assert.equal(await first, false);
    assert.equal(slots.waiting, 1, "the aborted waiter is out of the queue");
    slots.release();
    assert.equal(await second, true);
    assert.equal(slots.active, 1, "only the live waiter took the slot");
    slots.release();
    assert.equal(slots.active, 0);
  });

  it("a signal that is already aborted never queues and never takes a slot", async () => {
    const slots = createSlots(1);
    const gone = new AbortController();
    gone.abort();
    assert.equal(await slots.acquire(gone.signal), false);
    assert.equal(slots.active, 0);
    assert.equal(slots.waiting, 0);
  });

  it("aborting after the slot was granted changes nothing: the holder still releases it", async () => {
    const slots = createSlots(1);
    const ac = new AbortController();
    assert.equal(await slots.acquire(ac.signal), true);
    ac.abort();
    assert.equal(slots.active, 1);
    slots.release();
    assert.equal(slots.active, 0);
    assert.equal(await slots.acquire(), true, "the slot is reusable");
  });

  it("a waiter granted its slot is not affected by a later abort", async () => {
    const slots = createSlots(1);
    await slots.acquire();
    const ac = new AbortController();
    const w = slots.acquire(ac.signal);
    slots.release();
    assert.equal(await w, true);
    ac.abort();
    assert.equal(slots.active, 1);
  });
});

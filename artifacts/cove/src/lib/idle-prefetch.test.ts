import { afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { prefetchWhenIdle, whenIdle } from "./idle-prefetch";

const g = globalThis as { requestIdleCallback?: unknown };

describe("prefetchWhenIdle", () => {
  it("asks for nothing until the browser is idle, then for every page", () => {
    const calls: string[] = [];
    const loaders = ["a", "b", "c"].map((n) => () => { calls.push(n); return Promise.resolve(n); });
    let fire = () => {};
    prefetchWhenIdle(loaders, (run) => { fire = run; });
    assert.deepEqual(calls, []);
    fire();
    assert.deepEqual(calls, ["a", "b", "c"]);
  });

  it("goes on past a page that fails to load, without an unhandled rejection", async () => {
    const calls: string[] = [];
    const loaders = [
      () => { calls.push("a"); return Promise.reject(new Error("offline")); },
      () => { calls.push("b"); return Promise.resolve(); },
    ];
    const unhandled: unknown[] = [];
    const on = (e: unknown) => { unhandled.push(e); };
    process.on("unhandledRejection", on);
    try {
      prefetchWhenIdle(loaders, (run) => run());
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    } finally {
      process.off("unhandledRejection", on);
    }
    assert.deepEqual(calls, ["a", "b"]);
    assert.deepEqual(unhandled, []);
  });
});

describe("whenIdle", () => {
  afterEach(() => { mock.timers.reset(); delete g.requestIdleCallback; });

  it("uses requestIdleCallback, with a deadline so a busy page still gets there", () => {
    let seen: { timeout?: number } | undefined;
    let cb = () => {};
    g.requestIdleCallback = (f: () => void, opts: { timeout?: number }) => { cb = f; seen = opts; };
    let ran = 0;
    whenIdle(() => { ran++; });
    assert.equal(ran, 0);
    assert.ok(seen?.timeout && seen.timeout > 0, "a timeout is set");
    cb();
    assert.equal(ran, 1);
  });

  it("falls back to a timer where requestIdleCallback does not exist", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    let ran = 0;
    whenIdle(() => { ran++; });
    mock.timers.tick(1_999);
    assert.equal(ran, 0);
    mock.timers.tick(1);
    assert.equal(ran, 1);
  });
});

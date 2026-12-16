import { afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { assetUrls, browserSavesData, prefetchWhenIdle, whenIdle, workerControls } from "./idle-prefetch";

const g = globalThis as { requestIdleCallback?: unknown };
const none = { saveData: () => false, loadedAssets: () => [] as string[], controlled: () => Promise.resolve() };
const tick = () => new Promise((r) => setImmediate(r));

describe("when the person asked their browser to save data", () => {
  it("prefetchWhenIdle asks for nothing and does not even wait for idle: pages load when they are opened", async () => {
    const calls: string[] = [];
    let scheduled = 0;
    const loader = () => { calls.push("a"); return Promise.resolve(); };
    prefetchWhenIdle([loader], { ...none, schedule: (run) => { scheduled++; run(); }, saveData: () => true });
    assert.equal(scheduled, 0);
    assert.deepEqual(calls, []);
    prefetchWhenIdle([loader], { ...none, schedule: (run) => { scheduled++; run(); }, saveData: () => false });
    await tick();
    assert.deepEqual(calls, ["a"]);
  });

  it("browserSavesData reads navigator.connection.saveData, and is false where the browser has none (Firefox, Safari)", () => {
    const nav = globalThis.navigator as unknown as { connection?: unknown };
    assert.equal(browserSavesData(), false);
    Object.defineProperty(nav, "connection", { value: { saveData: true }, configurable: true });
    try {
      assert.equal(browserSavesData(), true);
      Object.defineProperty(nav, "connection", { value: { saveData: false }, configurable: true });
      assert.equal(browserSavesData(), false);
    } finally {
      delete nav.connection;
    }
  });
});

describe("prefetchWhenIdle", () => {
  it("asks for nothing until the browser is idle, then for every page", async () => {
    const calls: string[] = [];
    const loaders = ["a", "b", "c"].map((n) => () => { calls.push(n); return Promise.resolve(n); });
    let fire = () => {};
    prefetchWhenIdle(loaders, { ...none, schedule: (run) => { fire = run; } });
    assert.deepEqual(calls, []);
    fire();
    await tick();
    assert.deepEqual(calls, ["a", "b", "c"]);
  });

  it("waits for the service worker to take over the page before it asks: what it asks for before that is not cached", async () => {
    const calls: string[] = [];
    let controlNow = () => {};
    const controlled = () => new Promise<void>((resolve) => { controlNow = resolve; });
    prefetchWhenIdle([() => { calls.push("a"); return Promise.resolve(); }], { ...none, schedule: (run) => run(), controlled, loadedAssets: () => ["https://cove.example.test/assets/x.js"], get: (u) => { calls.push(u); return Promise.resolve(); } });
    await tick();
    assert.deepEqual(calls, [], "idle, but the worker is not in charge yet");
    controlNow();
    await tick();
    assert.deepEqual(calls, ["a", "https://cove.example.test/assets/x.js"]);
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
      prefetchWhenIdle(loaders, { ...none, schedule: (run) => run() });
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    } finally {
      process.off("unhandledRejection", on);
    }
    assert.deepEqual(calls, ["a", "b"]);
    assert.deepEqual(unhandled, []);
  });

  it("asks again for the scripts and styles this page already loaded, so the service worker, which did not control the page yet on a first visit, caches them", async () => {
    const got: string[] = [];
    const urls = ["https://cove.example.test/assets/index-1.js", "https://cove.example.test/assets/index-1.css"];
    prefetchWhenIdle([], { ...none, schedule: (run) => run(), loadedAssets: () => urls, get: (u) => { got.push(u); return u.endsWith(".css") ? Promise.reject(new Error("offline")) : Promise.resolve(); } });
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(got, urls, "every one is asked for, and a failure is ignored");
  });
});

describe("workerControls", () => {
  afterEach(() => { mock.timers.reset(); });
  const container = (controller: unknown) => Object.assign(new EventTarget(), { controller });

  it("is done at once where the page is already controlled, or there is no service worker (the desktop shell, plain http)", async () => {
    await workerControls(container({}));
    await workerControls(undefined);
  });

  it("waits for the worker to take over the page: a first visit installs it, activates it and only then it claims the page", async () => {
    const sw = container(null);
    let done = false;
    const waiting = workerControls(sw).then(() => { done = true; });
    await tick();
    assert.equal(done, false);
    sw.dispatchEvent(new Event("controllerchange"));
    await waiting;
    assert.equal(done, true);
  });

  it("stops waiting after a while, so a worker that never comes (blocked, failed to install) does not hold the prefetch back for ever", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    let done = false;
    const waiting = workerControls(container(null), 10_000).then(() => { done = true; });
    mock.timers.tick(9_999);
    await Promise.resolve();
    assert.equal(done, false);
    mock.timers.tick(1);
    await waiting;
    assert.equal(done, true);
  });
});

describe("assetUrls", () => {
  it("keeps this site's built files, once each, and drops everything else", () => {
    const names = [
      "https://cove.example.test/assets/index-1.js", "https://cove.example.test/assets/index-1.js", "https://cove.example.test/assets/index-1.css",
      "https://cove.example.test/api/dials", "https://cove.example.test/", "https://other.example.test/assets/x.js", "https://fonts.example.test/css2", "not a url",
    ];
    assert.deepEqual(assetUrls(names, "https://cove.example.test"), ["https://cove.example.test/assets/index-1.js", "https://cove.example.test/assets/index-1.css"]);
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

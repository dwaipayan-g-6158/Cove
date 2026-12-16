import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ChunkLoadError, recoverChunkLoad, reloadOnce } from "./chunk-recovery";

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("reloadOnce", () => {
  it("reloads the first time, not again within a minute, and again after that", () => {
    let reloads = 0;
    const win = { location: { reload: () => { reloads++; } } };
    const s = store();
    let t = 1_000_000;
    assert.equal(reloadOnce(win, s, () => t), true);
    assert.equal(reloads, 1);
    t += 59_000;
    assert.equal(reloadOnce(win, s, () => t), false);
    assert.equal(reloads, 1);
    t += 2_000;
    assert.equal(reloadOnce(win, s, () => t), true);
    assert.equal(reloads, 2);
  });

  it("does not reload while the browser is offline, and that does not use up the minute", () => {
    let reloads = 0;
    const win = { location: { reload: () => { reloads++; } } };
    const s = store();
    let online = false;
    assert.equal(reloadOnce(win, s, () => 1_000_000, () => online), false);
    assert.equal(reloads, 0);
    online = true;
    assert.equal(reloadOnce(win, s, () => 1_000_001, () => online), true);
    assert.equal(reloads, 1);
  });

  it("does not reload when it cannot remember that it did (blocked storage), so it cannot loop", () => {
    let reloads = 0;
    const win = { location: { reload: () => { reloads++; } } };
    const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    assert.equal(reloadOnce(win, blocked, () => 1), false);
    assert.equal(reloads, 0);
  });
});

describe("recoverChunkLoad", () => {
  it("passes a page that loads straight through, without a reload", async () => {
    let reloads = 0;
    const page = await recoverChunkLoad(() => Promise.resolve({ default: "page" }), () => { reloads++; return true; })();
    assert.deepEqual(page, { default: "page" });
    assert.equal(reloads, 0);
  });

  it("keeps the page waiting while the tab reloads, when its script failed to load", async () => {
    let reloads = 0;
    const load = recoverChunkLoad(() => Promise.reject(new Error("gone")), () => { reloads++; return true; });
    const outcome = await Promise.race([load().then(() => "settled", () => "settled"), new Promise((r) => setTimeout(() => r("waiting"), 50))]);
    assert.equal(outcome, "waiting");
    assert.equal(reloads, 1);
  });

  it("fails with a ChunkLoadError that carries the original error when a reload was already tried", async () => {
    const err = new Error("gone");
    await assert.rejects(recoverChunkLoad(() => Promise.reject(err), () => false)(), (e) => e instanceof ChunkLoadError && e.cause === err);
  });
});

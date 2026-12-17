import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { stampServiceWorker } from "./sw-stamp";

const sw = `/* worker */
const VERSION = "cove-v3";
const SHELL = ["/"];
self.addEventListener("install", () => {});
`;
const versionOf = (s: string) => /const VERSION = "([^"]+)";/.exec(s)![1]!;

describe("stampServiceWorker", () => {
  it("names the cache after the build, keeping the visible prefix and changing nothing else", () => {
    const out = stampServiceWorker(sw, ["index-abc.js", "home-def.js"]);
    assert.match(versionOf(out), /^cove-v3-[0-9a-f]{8}$/);
    assert.equal(out.replace(/const VERSION = "[^"]+";/, 'const VERSION = "cove-v3";'), sw);
  });

  it("gives the same name to the same build, whatever order the files were listed in", () => {
    assert.equal(versionOf(stampServiceWorker(sw, ["a.js", "b.js", "c.css"])), versionOf(stampServiceWorker(sw, ["c.css", "a.js", "b.js"])));
  });

  it("gives a new name when a bundle changes (its file name carries its content hash), or the worker itself does", () => {
    const base = versionOf(stampServiceWorker(sw, ["a-111.js", "b-222.js"]));
    assert.notEqual(versionOf(stampServiceWorker(sw, ["a-111.js", "b-333.js"])), base);
    assert.notEqual(versionOf(stampServiceWorker(sw, ["a-111.js"])), base);
    assert.notEqual(versionOf(stampServiceWorker(sw + "// changed\n", ["a-111.js", "b-222.js"])), base);
  });

  it("refuses a worker with no VERSION line to stamp, so a rewrite of it cannot quietly turn the pruning off", () => {
    assert.throws(() => stampServiceWorker("const V = 1;", ["a.js"]), /VERSION/);
    assert.throws(() => stampServiceWorker(sw.replace('"cove-v3"', "'cove-v3'"), ["a.js"]), /VERSION/);
  });
});

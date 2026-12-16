import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pageLoader, remembered } from "./page-loader";

const mod = { default: "Page", Other: "OtherPage" };
const pick = (m: typeof mod) => m.default as never;

describe("pageLoader", () => {
  it("loads the module the first time, through the recovery wrapper", async () => {
    let imports = 0;
    let wrapped = 0;
    const src = remembered(() => { imports++; return Promise.resolve(mod); });
    const ctor = pageLoader(src, pick, (load) => { wrapped++; return load; });
    assert.deepEqual(await ctor(), { default: "Page" });
    assert.equal(imports, 1);
    assert.equal(wrapped, 1);
  });

  it("answers at once, without a promise and without importing again, once the module is loaded (React.lazy then does not suspend)", async () => {
    let imports = 0;
    let wrapped = 0;
    const src = remembered(() => { imports++; return Promise.resolve(mod); });
    await src.load(); // e.g. the idle prefetch
    const ctor = pageLoader(src, pick, (load) => { wrapped++; return load; });
    let got: unknown;
    ctor().then((v) => { got = v; });
    assert.deepEqual(got, { default: "Page" }, "the callback ran before then() returned");
    assert.equal(imports, 1);
    assert.equal(wrapped, 0);
  });

  it("picks a named export for pages that share a module", async () => {
    const src = remembered(() => Promise.resolve(mod));
    const ctor = pageLoader(src, (m: typeof mod) => m.Other as never, (load) => load);
    assert.deepEqual(await ctor(), { default: "OtherPage" });
  });
});

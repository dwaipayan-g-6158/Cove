import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cleanLayout } from "../layout";

describe("cleanLayout", () => {
  it("keeps known parts, rounds numbers and turns colours into #rrggbb", () => {
    const out = cleanLayout({
      bg: "rgb(255, 255, 255)",
      blocks: [
        { k: "text", x: 5.123, y: 30, w: 40, h: 10, c: null },
        { k: "nav", x: 0, y: 0, w: 100, h: 8, c: "rgb(29, 78, 216)" },
      ],
    });
    assert.ok(out);
    assert.equal(out.bg, "#ffffff");
    assert.equal(out.blocks[0]!.k, "nav", "panels are drawn first");
    assert.equal(out.blocks[0]!.c, "#1d4ed8");
    assert.equal(out.blocks[1]!.x, 5.1);
  });
  it("drops unknown kinds, bad numbers, page text and markup", () => {
    const out = cleanLayout({
      bg: '"/><script>alert(1)</script>',
      blocks: [
        { k: "script", x: 0, y: 0, w: 10, h: 10 },
        { k: "head", x: "0", y: 0, w: 10, h: 10 },
        { k: "head", x: 0, y: 0, w: Infinity, h: 10 },
        { k: "head", x: 10, y: 10, w: 30, h: 5, c: "red; background:url(x)", text: "secret" },
        { k: "btn", x: 10, y: 20, w: 10, h: 5, c: "rgb(225, 29, 72)" },
      ],
    });
    assert.ok(out);
    assert.equal(out.bg, null);
    assert.equal(out.blocks.length, 2);
    assert.ok(!JSON.stringify(out).includes("secret"));
    assert.ok(!JSON.stringify(out).includes("script"));
  });
  it("clamps parts to the viewport", () => {
    const out = cleanLayout({ blocks: [{ k: "hero", x: -20, y: 90, w: 300, h: 50 }, { k: "text", x: 0, y: 0, w: 20, h: 5 }] });
    const hero = out!.blocks.find((b) => b.k === "hero")!;
    assert.deepEqual([hero.x, hero.y, hero.w, hero.h], [0, 90, 100, 10]);
  });
  it("caps how many parts are kept", () => {
    const blocks = Array.from({ length: 200 }, (_, i) => ({ k: "text", x: 0, y: (i % 100), w: 50 + (i % 7), h: 1 }));
    assert.ok(cleanLayout({ blocks })!.blocks.length <= 18);
  });
  it("returns null when there's too little to draw", () => {
    assert.equal(cleanLayout(null), null);
    assert.equal(cleanLayout({ blocks: "x" }), null);
    assert.equal(cleanLayout({ blocks: [{ k: "nav", x: 0, y: 0, w: 100, h: 8 }] }), null);
  });
});

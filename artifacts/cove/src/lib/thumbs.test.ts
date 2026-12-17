import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hashedTone, isUserPicture, minimalThumbUri, thumbMode, tileDark, toneFor, toneFromHex } from "./thumbs";

describe("tileDark", () => {
  it("follows the site when Cove knows whether it renders dark", () => {
    assert.equal(tileDark(false, true), true);
    assert.equal(tileDark(true, false), false);
  });
  it("follows the app theme when the site hasn't been checked", () => {
    assert.equal(tileDark(false, null), false);
    assert.equal(tileDark(true, undefined), true);
  });
  it("draws a dark site's tile dark in light theme", () => {
    assert.equal(minimalThumbUri("example.com", null, false, null, true), minimalThumbUri("example.com", null, true));
    assert.equal(minimalThumbUri("example.com", null, true, null, null), minimalThumbUri("example.com", null, true));
  });
});

describe("toneFromHex", () => {
  it("turns #rrggbb into a hue and saturation", () => {
    assert.deepEqual(toneFromHex("#ff0000"), { hue: 0, sat: 1 });
    assert.equal(toneFromHex("#0000ff")!.hue, 240);
    assert.equal(toneFromHex("#0b1228")!.hue, 226);
  });
  it("ignores greys and anything that isn't exactly #rrggbb", () => {
    for (const v of ["#808080", "#fff", "red", '#ff0000"/>', "", null, undefined]) assert.equal(toneFromHex(v), null, String(v));
  });
});

describe("toneFor priority", () => {
  it("curated brand list wins over the site's colour", () => {
    assert.deepEqual(toneFor("www.youtube.com", "#00ff00"), { hue: 0, sat: 1 });
  });
  it("site colour wins over the hashed colour", () => {
    assert.equal(toneFor("eliss-intro.onslate.in", "#0b1228").hue, 226);
  });
  it("falls back to the hashed colour", () => {
    assert.deepEqual(toneFor("example.com", null), hashedTone("example.com"));
    assert.deepEqual(toneFor("example.com", "not-a-colour"), hashedTone("example.com"));
  });
});

const LAYOUT = {
  v: 1,
  bg: "#ffffff",
  blocks: [
    { k: "nav", x: 0, y: 0, w: 100, h: 8, c: "#1d4ed8" },
    { k: "hero", x: 50, y: 15, w: 45, h: 50, c: null },
    { k: "head", x: 5, y: 20, w: 40, h: 8, c: "#111111" },
    { k: "text", x: 5, y: 32, w: 40, h: 15, c: null },
    { k: "btn", x: 5, y: 52, w: 14, h: 6, c: "#e11d48" },
  ],
};

describe("tiles drawn from the page layout", () => {
  it("gives different pages on the same site different tiles", () => {
    const a = minimalThumbUri("github.com", null, false, null, null, { url: "https://github.com/a/one" });
    const b = minimalThumbUri("github.com", null, false, null, null, { url: "https://github.com/b/two" });
    assert.notEqual(a, b);
  });
  it("follows the stored layout instead of the template", () => {
    const template = minimalThumbUri("example.com", null, false);
    const drawn = minimalThumbUri("example.com", null, false, null, null, { layout: LAYOUT });
    assert.notEqual(drawn, template);
    const svg = decodeURIComponent(drawn);
    assert.ok(svg.includes("#1d4ed8"), "uses the header colour");
    assert.ok(svg.includes("#e11d48"), "uses the button colour");
    assert.ok(svg.includes('x="100.0" y="18.8"'), "keeps the hero's position");
  });
  it("two different layouts give two different tiles", () => {
    const other = { ...LAYOUT, blocks: LAYOUT.blocks.map((b) => (b.k === "hero" ? { ...b, x: 5, w: 90 } : b)) };
    assert.notEqual(
      minimalThumbUri("example.com", null, false, null, null, { layout: LAYOUT }),
      minimalThumbUri("example.com", null, false, null, null, { layout: other }),
    );
  });
  it("falls back to the template for missing or bad layouts", () => {
    const template = minimalThumbUri("example.com", null, false);
    for (const bad of [null, {}, { blocks: "x" }, { blocks: [{ k: "nav", x: 0, y: 0, w: 100, h: 8 }] }])
      assert.equal(minimalThumbUri("example.com", null, false, null, null, { layout: bad }), template);
  });
  it("drops unsafe values from a stored layout", () => {
    const evil = {
      v: 1,
      bg: '"/><script>',
      blocks: [
        { k: "script", x: 0, y: 0, w: 50, h: 50, c: null },
        { k: "hero", x: 0, y: 0, w: 50, h: 50, c: '#fff"/><script>alert(1)</script>' },
        { k: "text", x: "1", y: 0, w: 5, h: 5, c: null },
        { k: "head", x: 10, y: 60, w: 30, h: 6, c: null },
      ],
    };
    const svg = decodeURIComponent(minimalThumbUri("example.com", null, false, null, null, { layout: evil }));
    assert.ok(!svg.includes("<script"));
    assert.ok(!svg.includes("NaN"));
  });
});

describe("minimalThumbUri", () => {
  it("changes with the site colour and never embeds the raw value", () => {
    const plain = minimalThumbUri("example.com", null, false);
    const tinted = minimalThumbUri("example.com", null, false, "#0b1228");
    assert.notEqual(plain, tinted);
    const evil = minimalThumbUri("example.com", null, false, '#000000"/><script>alert(1)</script>');
    assert.equal(evil, plain);
    assert.ok(!decodeURIComponent(evil).includes("<script"));
  });
});

describe("isUserPicture", () => {
  it("is true for a picture the user chose in the edit drawer", () => {
    for (const s of ["upload", "custom", "capture"]) assert.equal(isUserPicture(s), true, s);
  });
  it("is false for pictures Cove picked itself, and for none", () => {
    for (const s of ["og", "screenshot", "favicon", "none", "", null, undefined]) assert.equal(isUserPicture(s), false, String(s));
  });
});

describe("thumbMode", () => {
  const base = { hasPicture: true, userPicked: false, style: "minimal" as const };
  it("framed tiles always show the real picture, whatever Tile pictures is set to", () => {
    assert.equal(thumbMode({ ...base, framed: true }), "picture");
    assert.equal(thumbMode({ ...base, framed: true, style: "soft" }), "picture");
  });
  it("framed tiles with no picture fall back to the site's logo", () => {
    assert.equal(thumbMode({ ...base, framed: true, hasPicture: false }), "logo");
  });
  it("other styles follow Tile pictures: Minimal draws, a picture the user chose shows as it is", () => {
    assert.equal(thumbMode(base), "minimal");
    assert.equal(thumbMode({ ...base, userPicked: true }), "picture");
    assert.equal(thumbMode({ ...base, style: "soft" }), "soft");
    assert.equal(thumbMode({ ...base, style: "picture" }), "picture");
  });
  it("other styles never show a picture they don't have", () => {
    assert.equal(thumbMode({ ...base, hasPicture: false, style: "picture" }), "minimal");
    assert.equal(thumbMode({ ...base, hasPicture: false, userPicked: true }), "minimal");
  });
});

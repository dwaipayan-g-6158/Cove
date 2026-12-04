import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { deriveSiteStyle, followsViewerTheme, isChromatic, normalizeHex, parseCssColor, pickThemeColor, toHex } from "../color";

const hex = (s: string) => {
  const c = parseCssColor(s);
  return c ? toHex(c) : null;
};

describe("parseCssColor", () => {
  it("reads short and long hex, with and without alpha", () => {
    assert.equal(hex("#0af"), "#00aaff");
    assert.equal(hex("#0AF8"), "#00aaff");
    assert.equal(hex("#1a2b3c"), "#1a2b3c");
    assert.equal(hex("#1a2b3cff"), "#1a2b3c");
    assert.equal(parseCssColor("#1a2b3c80")!.a, 0.502);
  });
  it("reads named colours", () => {
    assert.equal(hex("navy"), "#000080");
    assert.equal(hex("  White "), "#ffffff");
  });
  it("reads rgb() and rgba() in comma and space syntax", () => {
    assert.equal(hex("rgb(255, 0, 0)"), "#ff0000");
    assert.equal(hex("rgb(0 128 255 / 50%)"), "#0080ff");
    assert.equal(parseCssColor("rgba(0, 0, 0, 0)")!.a, 0);
    assert.equal(hex("rgb(100%, 0%, 0%)"), "#ff0000");
  });
  it("reads hsl() and hsla()", () => {
    assert.equal(hex("hsl(0, 100%, 50%)"), "#ff0000");
    assert.equal(hex("hsl(120deg 100% 25%)"), "#008000");
    assert.equal(hex("hsla(0.5turn, 100%, 50%, 1)"), "#00ffff");
  });
  it("rejects junk and anything that could smuggle markup", () => {
    for (const s of ["", "red;", "#12", "#ggg", "url(x)", "rgb(1,2)", 'red"/><script>', "expression(alert(1))", "var(--brand)", "x".repeat(100)]) {
      assert.equal(parseCssColor(s), null, s);
    }
    assert.equal(parseCssColor(undefined), null);
    assert.equal(parseCssColor(42 as unknown as string), null);
  });
});

describe("normalizeHex", () => {
  it("only passes a plain #rrggbb", () => {
    assert.equal(normalizeHex("#A1B2C3"), "#a1b2c3");
    assert.equal(normalizeHex("#abc"), null);
    assert.equal(normalizeHex("red"), null);
    assert.equal(normalizeHex('#a1b2c3"/>'), null);
    assert.equal(normalizeHex(null), null);
    assert.equal(normalizeHex(123), null);
  });
});

describe("pickThemeColor", () => {
  it("prefers the entry without a media query", () => {
    const c = pickThemeColor([
      { content: "#000000", media: "(prefers-color-scheme: dark)" },
      { content: "#ff6600", media: null },
    ]);
    assert.equal(toHex(c!), "#ff6600");
  });
  it("falls back to the light-mode entry", () => {
    const c = pickThemeColor([
      { content: "#111111", media: "(prefers-color-scheme: dark)" },
      { content: "#2266ff", media: "(prefers-color-scheme: light)" },
    ]);
    assert.equal(toHex(c!), "#2266ff");
  });
  it("ignores unparseable and transparent entries", () => {
    assert.equal(pickThemeColor([{ content: "nope", media: null }, { content: "transparent", media: null }]), null);
    assert.equal(pickThemeColor(null), null);
  });
});

describe("isChromatic", () => {
  it("treats white, black and greys as having no colour", () => {
    for (const s of ["#ffffff", "#000000", "#808080", "#f5f5f5", "#0b0b0c"]) assert.equal(isChromatic(parseCssColor(s)!), false, s);
  });
  it("treats real hues as colours", () => {
    for (const s of ["#ff6600", "#1d4ed8", "#0f172a", "#16a34a"]) assert.equal(isChromatic(parseCssColor(s)!), true, s);
  });
});

describe("deriveSiteStyle", () => {
  it("uses a coloured theme-color as the colour", () => {
    assert.deepEqual(deriveSiteStyle({ themeColors: [{ content: "#e11d48", media: null }] }), { color: "#e11d48", dark: null, adaptive: false });
  });
  it("uses white or black theme-color only for light or dark", () => {
    assert.deepEqual(deriveSiteStyle({ themeColors: [{ content: "#ffffff", media: null }] }), { color: null, dark: false, adaptive: false });
    assert.deepEqual(deriveSiteStyle({ themeColors: [{ content: "#000", media: null }] }), { color: null, dark: true, adaptive: false });
  });
  it("reads a dark navy page from its rendered background", () => {
    const navy = "rgb(11, 18, 40)";
    const s = deriveSiteStyle({ background: [navy, navy, navy, "rgb(255, 255, 255)"] });
    assert.equal(s.dark, true);
    assert.equal(s.color, "#0b1228");
  });
  it("lets the rendered background decide dark over a coloured theme-color", () => {
    const s = deriveSiteStyle({ themeColors: [{ content: "#3b82f6", media: null }], background: ["rgb(255, 255, 255)", "rgb(255, 255, 255)"] });
    assert.deepEqual(s, { color: "#3b82f6", dark: false, adaptive: false });
  });
  it("treats a dark-only color-scheme as dark", () => {
    assert.deepEqual(deriveSiteStyle({ colorScheme: "dark" }), { color: null, dark: true, adaptive: false });
    assert.deepEqual(deriveSiteStyle({ colorScheme: "light dark" }), { color: null, dark: null, adaptive: true });
  });
  it("returns nothing for no input or junk", () => {
    assert.deepEqual(deriveSiteStyle(null), { color: null, dark: null, adaptive: false });
    assert.deepEqual(
      deriveSiteStyle({ themeColors: [{ content: "<svg>", media: null }], background: ["javascript:1"] }),
      { color: null, dark: null, adaptive: false },
    );
  });
});

describe("sites that follow the viewer's theme", () => {
  const black = ["rgb(0, 0, 0)", "rgb(0, 0, 0)"];
  const white = ["rgb(255, 255, 255)", "rgb(255, 255, 255)"];
  it("example.com style: dark when rendered dark, but light in forced light mode, is adaptive", () => {
    assert.equal(followsViewerTheme({ light: white, dark: black }), true);
    assert.deepEqual(deriveSiteStyle({ background: black, schemeBackgrounds: { light: white, dark: black } }), {
      color: null, dark: null, adaptive: true,
    });
  });
  it("a site that's dark in both modes is a dark site, even if it declares both schemes", () => {
    assert.equal(followsViewerTheme({ light: black, dark: black }), false);
    assert.deepEqual(deriveSiteStyle({ colorScheme: "light dark", background: black, schemeBackgrounds: { light: black, dark: black } }), {
      color: null, dark: true, adaptive: false,
    });
  });
  it("without both samples, a declared light+dark theme-color pair counts as adaptive", () => {
    const s = deriveSiteStyle({
      background: black,
      themeColors: [
        { content: "#ffffff", media: "(prefers-color-scheme: light)" },
        { content: "#000000", media: "(prefers-color-scheme: dark)" },
      ],
    });
    assert.deepEqual(s, { color: null, dark: null, adaptive: true });
  });
  it("ignores missing or junk samples", () => {
    assert.equal(followsViewerTheme(null), null);
    assert.equal(followsViewerTheme({ light: ["nope"], dark: black }), null);
  });
});

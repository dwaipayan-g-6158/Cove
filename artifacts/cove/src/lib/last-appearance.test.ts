import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyAppearanceTo, applyLastAppearance, LAST_APPEARANCE_KEY, parseLastAppearance, saveLastAppearance, serializeLastAppearance, type RootLike } from "./last-appearance";

function fakeRoot() {
  const style = new Map<string, string>();
  const classes = new Set<string>();
  const root: RootLike = {
    style: { setProperty: (k, v) => void style.set(k, v) },
    classList: { toggle: (c, on) => void (on ? classes.add(c) : classes.delete(c)) },
    dataset: {},
  };
  return { root, style, classes };
}
const sample = { vars: { "--primary": "184 62% 30%", "--background": "192 30% 96%" }, dark: true, themeId: "lagoon" };

describe("parseLastAppearance", () => {
  it("round-trips what was saved", () => assert.deepEqual(parseLastAppearance(serializeLastAppearance(sample)), sample));
  it("rejects missing, garbage and wrong-shaped input", () => {
    for (const raw of [null, undefined, "", "not json", "{}", '{"vars":{},"dark":true,"themeId":"x"}', '{"vars":{"--a":"1"},"dark":"yes","themeId":"x"}', '{"vars":{"--a":"1"},"dark":true}']) assert.equal(parseLastAppearance(raw), null, String(raw));
  });
  it("drops keys that are not custom properties and non-string values", () => {
    const got = parseLastAppearance(JSON.stringify({ vars: { "--ok": "1", "color": "red", "--n": 5 }, dark: false, themeId: "t" }));
    assert.deepEqual(got?.vars, { "--ok": "1" });
  });
  it("refuses an oversized value", () => assert.equal(parseLastAppearance("x".repeat(30_000)), null));
});

describe("applyAppearanceTo / applyLastAppearance", () => {
  it("writes the vars, the dark class, the theme id and color-scheme", () => {
    const f = fakeRoot();
    applyAppearanceTo(f.root, sample);
    assert.equal(f.style.get("--primary"), "184 62% 30%");
    assert.equal(f.style.get("color-scheme"), "dark");
    assert.ok(f.classes.has("dark"));
    assert.equal(f.root.dataset["theme"], "lagoon");
  });
  it("uses the cache when there is one", () => {
    const f = fakeRoot();
    applyLastAppearance({ root: f.root, storage: { getItem: (k) => (k === LAST_APPEARANCE_KEY ? serializeLastAppearance({ ...sample, dark: false }) : null) }, prefersDark: true });
    assert.ok(!f.classes.has("dark"));
    assert.equal(f.style.get("--background"), "192 30% 96%");
  });
  it("without a cache follows the OS dark preference and nothing else", () => {
    const f = fakeRoot();
    applyLastAppearance({ root: f.root, storage: { getItem: () => null }, prefersDark: true });
    assert.ok(f.classes.has("dark"));
    assert.equal(f.style.get("color-scheme"), "dark");
    assert.equal(f.style.get("--primary"), undefined);
  });
  it("survives storage that throws", () => {
    const f = fakeRoot();
    applyLastAppearance({ root: f.root, storage: { getItem: () => { throw new Error("blocked"); } }, prefersDark: false });
    assert.ok(!f.classes.has("dark"));
  });
});

describe("saveLastAppearance", () => {
  it("stores the serialised form and tolerates a failing store", () => {
    let saved = "";
    saveLastAppearance(sample, { setItem: (_k, v) => { saved = v; } });
    assert.equal(saved, serializeLastAppearance(sample));
    assert.doesNotThrow(() => saveLastAppearance(sample, { setItem: () => { throw new Error("full"); } }));
    assert.doesNotThrow(() => saveLastAppearance(sample, null));
  });
});

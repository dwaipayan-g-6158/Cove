import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { frameTokenCss, googleFontImport, heightFromBlocks, isShownThrough, isToastShown, settleHeight, type BoxFacts, type BlockBox, type HeightState } from "./auth-frame";

const LIGHT: Record<string, string> = {
  "--foreground": " 204 42% 14%", "--muted-foreground": "202 14% 37%", "--border": "194 22% 86%", "--background": "192 30% 96%",
  "--secondary": "190 26% 92%", "--primary": "184 62% 30%", "--primary-foreground": "180 40% 98%", "--ring": "184 62% 30%", "--destructive": "4 66% 45%",
  "--app-font-sans": "'Geist', 'DM Sans', system-ui, sans-serif", "--app-font-mono": "'Geist Mono', ui-monospace, monospace",
};
const read = (m: Record<string, string>) => (n: string) => m[n] ?? "";

describe("frameTokenCss", () => {
  it("wraps bare HSL triplets in hsl() and trims them", () => {
    const css = frameTokenCss(read(LIGHT), false);
    assert.match(css, /--cove-fg:hsl\(204 42% 14%\);/);
    assert.match(css, /--cove-accent:hsl\(184 62% 30%\);/);
    assert.match(css, /--cove-ring:hsl\(184 62% 30% \/ \.3\);/);
    assert.match(css, /--cove-on-accent:hsl\(180 40% 98%\);/);
  });
  it("hovers darker in light mode and lighter in dark mode", () => {
    assert.match(frameTokenCss(read(LIGHT), false), /--cove-accent-h:color-mix\(in srgb, hsl\(184 62% 30%\) 82%, black\);/);
    assert.match(frameTokenCss(read(LIGHT), true), /--cove-accent-h:color-mix\(in srgb, hsl\(184 62% 30%\) 82%, white\);/);
  });
  it("sets color-scheme from the dark flag", () => {
    assert.match(frameTokenCss(read(LIGHT), false), /color-scheme:light;/);
    assert.match(frameTokenCss(read(LIGHT), true), /color-scheme:dark;/);
  });
  it("passes the host font stacks through", () => {
    const css = frameTokenCss(read(LIGHT), false);
    assert.ok(css.includes("--cove-font:'Geist', 'DM Sans', system-ui, sans-serif;"));
    assert.ok(css.includes("--cove-mono:'Geist Mono', ui-monospace, monospace;"));
  });
  it("leaves out tokens the host has not set instead of writing empty values", () => {
    const css = frameTokenCss(read({ "--primary": "10 80% 50%" }), false);
    assert.ok(!css.includes("--cove-fg"));
    assert.ok(!css.includes("--cove-font"));
    assert.ok(css.includes("--cove-accent:hsl(10 80% 50%);"));
    assert.ok(!/:;|:hsl\(\)/.test(css));
  });
  it("starts with an @import only for a non-Cove font", () => {
    assert.ok(!frameTokenCss(read(LIGHT), false).startsWith("@import"));
    const css = frameTokenCss(read({ ...LIGHT, "--app-font-sans": "'Plus Jakarta Sans', 'Geist', sans-serif" }), false);
    assert.ok(css.startsWith('@import url("https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600&display=swap");'));
  });
});

describe("googleFontImport", () => {
  it("skips Cove's own and generic stacks", () => {
    for (const s of ["", "'Geist', sans-serif", "Geist", "'DM Sans', sans-serif", "system-ui", "ui-sans-serif, sans-serif"]) assert.equal(googleFontImport(s), "", s);
  });
  it("imports a chosen web font", () => {
    assert.match(googleFontImport("'Inter', 'Geist', sans-serif"), /family=Inter:wght@400;500;600/);
  });
});

describe("isToastShown", () => {
  it("is true only for a top at or below zero offset", () => {
    assert.equal(isToastShown("20px"), true);
    assert.equal(isToastShown("0px"), true);
    assert.equal(isToastShown("-100px"), false);
    assert.equal(isToastShown("-150px"), false);
    assert.equal(isToastShown(""), false);
    assert.equal(isToastShown(null), false);
    assert.equal(isToastShown(undefined), false);
  });
});

describe("isShownThrough", () => {
  const box = (o: Partial<BoxFacts> = {}): BoxFacts => ({ visibility: "visible", opacity: "1", overflow: "visible", width: 300, height: 44, ...o });
  it("shows an ordinary field", () => assert.equal(isShownThrough([box(), box(), box()]), true));
  it("hides a field inside Zoho's zero-height overflow:hidden wrapper (#password_container.zeroheight)", () => {
    assert.equal(isShownThrough([box(), box(), box({ overflow: "hidden", height: 0 }), box({ height: 104 })]), false);
  });
  it("lets a zero-height ancestor through when it does not clip", () => {
    assert.equal(isShownThrough([box(), box({ height: 0 })]), true);
  });
  it("hides invisible or fully transparent boxes anywhere on the way up", () => {
    assert.equal(isShownThrough([box({ visibility: "hidden" })]), false);
    assert.equal(isShownThrough([box(), box({ opacity: "0" })]), false);
  });
  it("hides a marker with no size and an empty chain is shown only vacuously", () => {
    assert.equal(isShownThrough([box({ width: 0 })]), false);
  });
});

describe("heightFromBlocks", () => {
  const blk = (o: Partial<BlockBox>): BlockBox => ({ top: 14, bottom: 191, marginBottom: 0, flow: true, ...o });
  it("is the lowest block plus the space above the first one", () => assert.equal(heightFromBlocks([blk({})]), 205));
  it("uses the lowest of several blocks and counts its bottom margin", () => {
    assert.equal(heightFromBlocks([blk({}), blk({ top: 20, bottom: 230, marginBottom: 6 })]), 250);
  });
  it("ignores hidden, fixed and absolute blocks and zero-height ones", () => {
    assert.equal(heightFromBlocks([blk({}), blk({ top: 0, bottom: 900, flow: false }), blk({ top: 0, bottom: 0 })]), 205);
  });
  it("is 0 when nothing is drawn yet", () => {
    assert.equal(heightFromBlocks([]), 0);
    assert.equal(heightFromBlocks([blk({ flow: false })]), 0);
  });
  it("shrinks as the content shrinks (the body never could)", () => {
    assert.ok(heightFromBlocks([blk({ bottom: 152 })]) < heightFromBlocks([blk({ bottom: 191 })]));
  });
});

describe("settleHeight", () => {
  const fresh: HeightState = { applied: null, pending: null };
  it("applies a document's first reading at once, so the frame is revealed at its true size", () => {
    const s = settleHeight(fresh, 166);
    assert.deepEqual(s, { state: { applied: 166, pending: null }, apply: 166, recheck: false });
  });
  it("does nothing while the reading matches what is applied (within a pixel)", () => {
    const s = settleHeight({ applied: 166, pending: null }, 167);
    assert.deepEqual(s, { state: { applied: 166, pending: null }, apply: null, recheck: false });
  });
  it("holds a changed reading until a second one agrees, and asks for a quick second look", () => {
    const s = settleHeight({ applied: 166, pending: null }, 233);
    assert.deepEqual(s, { state: { applied: 166, pending: 233 }, apply: null, recheck: true });
  });
  it("applies the change once two readings in a row agree", () => {
    const s = settleHeight({ applied: 166, pending: 206 }, 206);
    assert.deepEqual(s, { state: { applied: 206, pending: null }, apply: 206, recheck: false });
  });
  it("never applies the mid-animation overshoot (email to password read 233, then settled at 206)", () => {
    let st: HeightState = { applied: 166, pending: null };
    const applied: number[] = [];
    for (const reading of [233, 206, 206, 206]) {
      const s = settleHeight(st, reading);
      st = s.state;
      if (s.apply !== null) applied.push(s.apply);
    }
    assert.deepEqual(applied, [206]);
  });
  it("drops a pending height that the content has moved back from", () => {
    const s = settleHeight({ applied: 166, pending: 233 }, 166);
    assert.deepEqual(s, { state: { applied: 166, pending: null }, apply: null, recheck: false });
  });
});

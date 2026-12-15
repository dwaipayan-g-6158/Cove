import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { washSaturation } from "./themes";

describe("washSaturation", () => {
  it("leaves the wash alone at strength 0", () => {
    assert.equal(washSaturation(0), 1);
  });
  it("raises the tint as the slider rises, so Plain shows the change", () => {
    assert.ok(washSaturation(0.5) > washSaturation(0.15));
    assert.ok(washSaturation(1) > washSaturation(0.85));
  });
  it("is clearly stronger at full strength than at the low end", () => {
    assert.ok(washSaturation(1) - washSaturation(0.15) >= 2);
  });
  it("leaves dark washes alone: they are already saturated glows", () => {
    for (const s of [0, 0.15, 0.85, 1]) assert.equal(washSaturation(s, true), 1);
  });
  it("stays in range for out-of-range input", () => {
    assert.equal(washSaturation(-1), washSaturation(0));
    assert.equal(washSaturation(5), washSaturation(1));
  });
});

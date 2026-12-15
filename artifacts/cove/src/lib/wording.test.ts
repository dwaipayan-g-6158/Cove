import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { plural, tokenPrefixLabel } from "./wording";

describe("plural", () => {
  it("uses the singular for exactly one", () => {
    assert.equal(plural(1, "link"), "1 link");
  });
  it("uses the plural otherwise", () => {
    assert.equal(plural(0, "link"), "0 links");
    assert.equal(plural(3, "link"), "3 links");
  });
});

describe("tokenPrefixLabel", () => {
  it("does not double an ellipsis the server already added", () => {
    assert.equal(tokenPrefixLabel("cove_abcd…"), "cove_abcd…");
  });
  it("adds one ellipsis when there is none", () => {
    assert.equal(tokenPrefixLabel("cove_abcd"), "cove_abcd…");
  });
});

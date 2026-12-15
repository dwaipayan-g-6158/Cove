import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isGroupTabId, isTileId, moveIndices } from "./dnd-ids";

describe("isGroupTabId / isTileId", () => {
  it("treats g-<id> as a group tab", () => {
    assert.equal(isGroupTabId("g-123"), true);
    assert.equal(isTileId("g-123"), false);
  });
  it("treats Data Store ROWID strings (and numbers) as tiles", () => {
    assert.equal(isTileId("3786000000012345"), true);
    assert.equal(isGroupTabId("3786000000012345"), false);
    assert.equal(isTileId(42), true);
  });
});

describe("moveIndices", () => {
  const ids = ["g-1", "g-2", "g-3"];
  it("returns from/to for two known ids", () => {
    assert.deepEqual(moveIndices(ids, "g-3", "g-1"), [2, 0]);
  });
  it("returns null when the dragged id is unknown (never reorder on a miss)", () => {
    assert.equal(moveIndices(ids, "3786000000012345", "g-1"), null);
  });
  it("returns null when the target is unknown or the same", () => {
    assert.equal(moveIndices(ids, "g-1", "nope"), null);
    assert.equal(moveIndices(ids, "g-2", "g-2"), null);
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { conversationAfterDelete, conversationToAutoOpen } from "./conversation-pick";

describe("conversationToAutoOpen", () => {
  it("opens the newest conversation on first load", () => {
    assert.equal(conversationToAutoOpen(null, ["c2", "c1"], false), "c2");
  });
  it("does nothing while the list is loading or empty", () => {
    assert.equal(conversationToAutoOpen(null, undefined, false), null);
    assert.equal(conversationToAutoOpen(null, [], false), null);
  });
  it("keeps a blank thread after New conversation (already auto-opened once)", () => {
    assert.equal(conversationToAutoOpen(null, ["c2", "c1"], true), null);
  });
  it("never replaces a conversation the user has open", () => {
    assert.equal(conversationToAutoOpen("c1", ["c2", "c1"], false), null);
  });
});

describe("conversationAfterDelete", () => {
  it("opens the newest remaining conversation, skipping the deleted one still in the stale list", () => {
    assert.equal(conversationAfterDelete(["c3", "c2", "c1"], "c3"), "c2");
    assert.equal(conversationAfterDelete(["c3", "c2"], "c2"), "c3");
  });
  it("returns null when nothing is left", () => {
    assert.equal(conversationAfterDelete(["c1"], "c1"), null);
    assert.equal(conversationAfterDelete(undefined, "c1"), null);
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { enrichLane, LAYOUT_ONLY } from "../enrich";

describe("enrichLane: only whole-library Retake all runs on the slow lane", () => {
  it("puts Retake all on the background lane", () => {
    assert.equal(enrichLane({ thumbnail: true, forceThumbnail: true, screenshotFirst: true, keepUserPicture: true, lowPriority: true }), "background");
  });
  it("keeps everything else on the main lane", () => {
    assert.equal(enrichLane({}), "main");
    assert.equal(enrichLane({ metadata: true, thumbnail: true, tags: true, health: true }), "main"); // a link you just added
    assert.equal(enrichLane({ thumbnail: true, forceThumbnail: true, screenshotFirst: true }), "main"); // Refresh on selected tiles
    assert.equal(enrichLane(LAYOUT_ONLY), "main");
  });
});

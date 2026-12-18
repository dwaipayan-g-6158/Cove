import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { enrichLane, LAYOUT_ONLY } from "../enrich";

describe("enrichLane: whole-library jobs (Retake all, Refresh tile pictures) run on the slow lane", () => {
  it("puts Retake all on the background lane", () => {
    assert.equal(enrichLane({ thumbnail: true, forceThumbnail: true, screenshotFirst: true, keepUserPicture: true, lowPriority: true }), "background");
  });
  it("puts Refresh tile pictures (layouts for the whole library) on the background lane", () => {
    assert.equal(enrichLane(LAYOUT_ONLY), "background");
    assert.equal(enrichLane({ ...LAYOUT_ONLY, forceLayout: true }), "background"); // Redo all
  });
  it("keeps everything else on the main lane", () => {
    assert.equal(enrichLane({}), "main");
    assert.equal(enrichLane({ metadata: true, thumbnail: true, tags: true, health: true }), "main"); // a link you just added
    assert.equal(enrichLane({ thumbnail: true, forceThumbnail: true, screenshotFirst: true }), "main"); // Refresh on selected tiles
  });
});

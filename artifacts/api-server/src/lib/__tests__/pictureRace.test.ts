import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { keepPictureChosenMeanwhile } from "../enrich";

const patch = { thumbnailUrl: "/api/thumbnails/new.jpg", thumbnailSource: "screenshot" as const, siteColor: "#112233", enrichmentStatus: "done" };

describe("keepPictureChosenMeanwhile: a refresh never writes over a picture that changed while it was working", () => {
  it("drops the new picture when the user uploaded one meanwhile, and keeps every other field", () => {
    const out = keepPictureChosenMeanwhile(patch, { thumbnailUrl: null, thumbnailSource: "favicon" }, { thumbnailUrl: "/api/thumbnails/up.jpg", thumbnailSource: "upload" });
    assert.equal(out.thumbnailUrl, undefined);
    assert.equal(out.thumbnailSource, undefined);
    assert.equal(out.siteColor, "#112233");
    assert.equal(out.enrichmentStatus, "done");
  });
  it("drops it when the source alone changed, or the address alone changed", () => {
    for (const current of [
      { thumbnailUrl: "/a.jpg", thumbnailSource: "custom" },
      { thumbnailUrl: "/b.jpg", thumbnailSource: "og" },
    ]) {
      const out = keepPictureChosenMeanwhile(patch, { thumbnailUrl: "/a.jpg", thumbnailSource: "og" }, current);
      assert.equal(out.thumbnailUrl, undefined, JSON.stringify(current));
      assert.equal(out.thumbnailSource, undefined, JSON.stringify(current));
    }
  });
  it("writes the new picture when nothing changed, treating null and undefined alike", () => {
    assert.deepEqual(keepPictureChosenMeanwhile(patch, { thumbnailUrl: "/a.jpg", thumbnailSource: "og" }, { thumbnailUrl: "/a.jpg", thumbnailSource: "og" }), patch);
    assert.deepEqual(keepPictureChosenMeanwhile(patch, { thumbnailUrl: null, thumbnailSource: null }, { thumbnailSource: undefined, thumbnailUrl: undefined }), patch);
  });
  it("leaves a patch with no picture in it alone", () => {
    const noPic = { siteColor: "#112233" };
    assert.deepEqual(keepPictureChosenMeanwhile(noPic, { thumbnailUrl: null }, { thumbnailUrl: "/x.jpg", thumbnailSource: "upload" }), noPic);
  });
});

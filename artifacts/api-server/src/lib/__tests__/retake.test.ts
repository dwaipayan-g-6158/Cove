import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { keepPictureOnRetake, retakeable } from "../enrich";

describe("retakeable: Retake all pictures never replaces a picture the user chose", () => {
  it("skips an upload, an image link and a page capture the user took", () => {
    for (const s of ["upload", "custom", "capture"]) assert.equal(retakeable(s), false, s);
  });
  it("retakes pictures Cove picked itself, and links with no picture", () => {
    for (const s of ["og", "screenshot", "favicon", "none", "", null, undefined]) assert.equal(retakeable(s), true, String(s));
  });
});

describe("keepPictureOnRetake: Retake all never replaces a picture the user chose, or a screenshot with a lesser one", () => {
  const patch = { thumbnailUrl: "/api/thumbnails/new.jpg", thumbnailSource: "screenshot" as const, siteColor: "#112233", enrichmentStatus: "done" };
  it("drops the new picture when the dial now holds one the user chose", () => {
    for (const s of ["upload", "custom", "capture"]) {
      const out = keepPictureOnRetake(patch, { thumbnailSource: s }, true);
      assert.equal(out.thumbnailUrl, undefined, s);
      assert.equal(out.thumbnailSource, undefined, s);
      assert.equal(out.siteColor, "#112233", "other fields still apply");
      assert.equal(out.enrichmentStatus, "done");
    }
  });
  it("writes the new picture over one Cove took itself", () => {
    assert.deepEqual(keepPictureOnRetake(patch, { thumbnailSource: "og" }, true), patch);
    assert.deepEqual(keepPictureOnRetake(patch, { thumbnailSource: null }, true), patch);
  });
  it("keeps an existing screenshot when the retake could only find an og image or a logo", () => {
    for (const source of ["og", "favicon", "none"] as const) {
      const out = keepPictureOnRetake({ ...patch, thumbnailSource: source }, { thumbnailSource: "screenshot" }, true);
      assert.equal(out.thumbnailUrl, undefined, source);
      assert.equal(out.thumbnailSource, undefined, source);
      assert.equal(out.siteColor, "#112233");
    }
  });
  it("lets a fresh screenshot replace the old one", () => {
    assert.deepEqual(keepPictureOnRetake(patch, { thumbnailSource: "screenshot" }, true), patch);
  });
  it("is off for every other kind of refresh, which may replace a picture as before", () => {
    assert.deepEqual(keepPictureOnRetake(patch, { thumbnailSource: "upload" }, false), patch);
  });
});

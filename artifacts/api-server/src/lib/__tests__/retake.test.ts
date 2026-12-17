import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { retakeable } from "../enrich";

describe("retakeable: Retake all pictures never replaces a picture the user chose", () => {
  it("skips an upload, an image link and a page capture the user took", () => {
    for (const s of ["upload", "custom", "capture"]) assert.equal(retakeable(s), false, s);
  });
  it("retakes pictures Cove picked itself, and links with no picture", () => {
    for (const s of ["og", "screenshot", "favicon", "none", "", null, undefined]) assert.equal(retakeable(s), true, String(s));
  });
});

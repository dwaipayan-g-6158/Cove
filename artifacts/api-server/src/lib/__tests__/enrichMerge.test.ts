import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { keepUserEdits } from "../enrich";

const start = { title: "Example", titleLocked: false, description: null, tags: [] as string[], category: null, contentType: null };
const auto = { title: "Example Domain", description: "An example", tags: ["web"], category: "Reference", contentType: "Homepage", enrichmentStatus: "done" };

describe("keepUserEdits: enrichment never overwrites edits made while it ran", () => {
  it("writes every field when nothing changed meanwhile", () => {
    assert.deepEqual(keepUserEdits(start, { ...start }, auto), auto);
  });
  it("keeps a category and kind the user set meanwhile", () => {
    const out = keepUserEdits(start, { ...start, category: "X", contentType: "Video" }, auto);
    assert.equal(out.category, undefined);
    assert.equal(out.contentType, undefined);
    assert.deepEqual(out.tags, ["web"]);
    assert.equal(out.enrichmentStatus, "done");
  });
  it("keeps tags the user set meanwhile, compared by value", () => {
    assert.equal(keepUserEdits(start, { ...start, tags: ["mine"] }, auto).tags, undefined);
    assert.deepEqual(keepUserEdits({ ...start, tags: ["a"] }, { ...start, tags: ["a"] }, auto).tags, ["web"]);
  });
  it("keeps a title or description the user set meanwhile", () => {
    const out = keepUserEdits(start, { ...start, title: "Mine", titleLocked: true, description: "my note" }, auto);
    assert.equal(out.title, undefined);
    assert.equal(out.description, undefined);
    assert.equal(out.category, "Reference");
  });
  it("does not touch the caller's patch", () => {
    const patch = { ...auto };
    keepUserEdits(start, { ...start, category: "X" }, patch);
    assert.equal(patch.category, "Reference");
  });
});

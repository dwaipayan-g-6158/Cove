import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { adoptServerChanges, formOf } from "./dial-form";

const dial = {
  title: "Old title", url: "https://example.test/a", description: null, notes: null, tags: ["design", "reading"],
  category: null, contentType: null, groupId: null as string | null,
};

describe("formOf", () => {
  it("writes a link as the drawer's text fields", () => {
    assert.deepEqual(formOf(dial), {
      title: "Old title", url: "https://example.test/a", description: "", notes: "", tags: "design, reading", category: "", contentType: "", groupId: "none",
    });
    assert.equal(formOf({ ...dial, groupId: "42", category: "Docs" }).groupId, "42");
    assert.equal(formOf({ ...dial, category: "Docs" }).category, "Docs");
  });
});

describe("adoptServerChanges", () => {
  const base = formOf(dial);

  it("takes what the server changed into the fields the person has not touched", () => {
    const next = formOf({ ...dial, title: "Finished page title", description: "About the page", category: "Docs", tags: ["design", "reading", "docs"] });
    assert.deepEqual(adoptServerChanges(base, base, next), next);
  });

  it("keeps the fields the person has typed in, and still takes the rest", () => {
    const typed = { ...base, notes: "my own note", title: "My title" };
    const next = formOf({ ...dial, title: "Finished page title", description: "About the page" });
    assert.deepEqual(adoptServerChanges(typed, base, next), { ...next, notes: "my own note", title: "My title" });
  });

  it("returns the very same form when nothing the person has not touched changed, so the drawer does not draw again", () => {
    const typed = { ...base, notes: "my own note" };
    assert.equal(adoptServerChanges(typed, base, base), typed);
    assert.equal(adoptServerChanges(base, base, formOf(dial)), base);
  });

  it("a field the person typed the server's new value into is simply that value", () => {
    const typed = { ...base, title: "Finished page title" };
    const next = formOf({ ...dial, title: "Finished page title" });
    assert.deepEqual(adoptServerChanges(typed, base, next), typed);
  });
});

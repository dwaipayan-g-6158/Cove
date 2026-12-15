import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hiddenBy } from "./hidden-sites";

describe("hiddenBy: which hidden-site entry covers a link's domain (the server's rule for search)", () => {
  it("matches the domain itself", () => {
    assert.equal(hiddenBy("news.example.com", ["news.example.com"]), "news.example.com");
  });
  it("matches a parent domain, so hiding example.com also hides docs.example.com", () => {
    assert.equal(hiddenBy("docs.example.com", ["other.test", "example.com"]), "example.com");
  });
  it("does not match a sibling, a child of the link, or a look-alike that only ends the same way", () => {
    assert.equal(hiddenBy("example.com", ["docs.example.com"]), null);
    assert.equal(hiddenBy("docs.example.com", ["cs.example.com"]), null);
    assert.equal(hiddenBy("notexample.com", ["example.com"]), null);
  });
  it("is null when nothing is hidden", () => {
    assert.equal(hiddenBy("example.com", []), null);
  });
});

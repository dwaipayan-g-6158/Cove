import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isAllowedEmail, normalizeEmail } from "../access";

describe("access: allowed email domains", () => {
  it("accepts @zohocorp.com plus the dwaipayan.g@zohotest.com exception", () => {
    assert.equal(isAllowedEmail("a.b@zohocorp.com"), true);
    assert.equal(isAllowedEmail("  Dwaipayan.G@ZohoTest.com "), true);
    assert.equal(isAllowedEmail("dwaipayan@zohotest.com"), false);
    assert.equal(isAllowedEmail("other@zohotest.com"), false);
    assert.equal(isAllowedEmail("dwaipayan.g@zohotest.com.evil.io"), false);
    assert.equal(isAllowedEmail("a@gmail.com"), false);
    assert.equal(isAllowedEmail("a@zoho.com"), false);
  });
  it("refuses missing, malformed and look-alike addresses", () => {
    for (const bad of [undefined, null, "", "   ", "zohocorp.com", "a@", "a@sub.zohocorp.com", "a@zohocorp.com.evil.io", "a@evilzohocorp.com", "a@zohocorp.co", "a b@zohocorp.com", "a@zohocorp.com@x.com", 42]) {
      assert.equal(isAllowedEmail(bad), false, String(bad));
    }
  });
  it("normalizes case and whitespace", () => {
    assert.equal(normalizeEmail(" X@ZohoCorp.com "), "x@zohocorp.com");
    assert.equal(normalizeEmail("nope"), null);
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isAllowedEmail, normalizeEmail, pickActivationInvite } from "../access";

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

describe("access: activation invite", () => {
  const base = { usedAt: null, revokedAt: null, expiresAt: null, createdAt: new Date(1000) };
  it("picks the oldest pending invite for the address", () => {
    const rows = [
      { ...base, id: "2", email: "a@zohocorp.com", createdAt: new Date(2000) },
      { ...base, id: "1", email: "A@zohocorp.com" },
    ];
    assert.equal(pickActivationInvite(rows, "a@zohocorp.com")?.id, "1");
  });
  it("ignores used, revoked, expired and other-address invites", () => {
    const now = 10_000;
    const rows = [
      { ...base, id: "u", email: "a@zohocorp.com", usedAt: new Date(1) },
      { ...base, id: "r", email: "a@zohocorp.com", revokedAt: new Date(1) },
      { ...base, id: "e", email: "a@zohocorp.com", expiresAt: new Date(5) },
      { ...base, id: "o", email: "b@zohocorp.com" },
      { ...base, id: "n", email: null },
    ];
    assert.equal(pickActivationInvite(rows, "a@zohocorp.com", now), null);
  });
});

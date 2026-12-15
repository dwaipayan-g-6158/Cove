import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { loginFromLocation, recoveryUrl, zaidFromInit } from "./recovery-url";

describe("loginFromLocation", () => {
  it("reads the fragment first, then the query", () => {
    assert.equal(loginFromLocation("#login=A@b.com", "?login=c@d.com"), "a@b.com");
    assert.equal(loginFromLocation("", "?x=1&login=c%40d.com"), "c@d.com");
  });
  it("keeps a raw plus as a plus", () => {
    assert.equal(loginFromLocation("#login=me+tag@x.io", ""), "me+tag@x.io");
  });
  it("rejects malformed, oversized or missing addresses", () => {
    assert.equal(loginFromLocation("#login=not-an-email", ""), "");
    assert.equal(loginFromLocation("#login=a@b", ""), "");
    assert.equal(loginFromLocation("#login=<script>@x.com", ""), "");
    assert.equal(loginFromLocation(`#login=${"a".repeat(65)}@x.com`, ""), "");
    assert.equal(loginFromLocation("#login=%E0%A4%A", ""), "");
    assert.equal(loginFromLocation("", ""), "");
  });
});

describe("zaidFromInit", () => {
  it("extracts the zaid or returns empty", () => {
    assert.equal(zaidFromInit('project_Id : "1", zaid : "50048824983",'), "50048824983");
    assert.equal(zaidFromInit("nothing here"), "");
    assert.equal(zaidFromInit('zaid : "12"'), "");
  });
});

describe("recoveryUrl", () => {
  it("builds a same-origin recovery address that returns to /sign-in", () => {
    const u = new URL(recoveryUrl("https://h.example", "123456", "a+b@x.io"));
    assert.equal(u.origin, "https://h.example");
    assert.equal(u.pathname, "/accounts/p/123456/password");
    assert.equal(u.searchParams.get("LOGIN_ID"), "a+b@x.io");
    assert.equal(u.searchParams.get("serviceurl"), "https://h.example/sign-in");
    assert.equal(u.searchParams.get("css_url"), "https://h.example/catalyst-recovery.css?v=11");
    assert.equal(u.searchParams.get("portal"), "123456");
  });
});

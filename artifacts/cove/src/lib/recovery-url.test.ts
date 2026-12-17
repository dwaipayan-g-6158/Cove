import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { AUTH_CSS_VERSION, loginFromLocation, recoverPath, recoveryUrl, zaidFromInit } from "./recovery-url";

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
    assert.equal(u.searchParams.get("css_url"), `https://h.example/catalyst-recovery.css?v=${AUTH_CSS_VERSION}`);
    assert.equal(u.searchParams.get("portal"), "123456");
  });
});

describe("recoverPath", () => {
  it("opens Cove's own reset page with the address in the fragment, which never reaches a server log", () => {
    assert.equal(recoverPath("dwaipayan.g@zohocorp.com"), "/recover#login=dwaipayan.g%40zohocorp.com");
    assert.equal(loginFromLocation(new URL(recoverPath("a+b@x.io"), "https://h.example").hash, ""), "a+b@x.io");
  });
  it("normalises the case and falls back to the bare page for an unusable address", () => {
    assert.equal(recoverPath("Me@X.io"), "/recover#login=me%40x.io");
    assert.equal(recoverPath(""), "/recover");
    assert.equal(recoverPath("<script>@x.com"), "/recover");
  });
});

describe("AUTH_CSS_VERSION", () => {
  it("matches the ?v= both sheets import, so a cached older sheet is never reused", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (f: string) => readFileSync(new URL(`../../public/${f}`, import.meta.url), "utf8");
    for (const f of ["catalyst-auth.css", "catalyst-recovery.css"]) {
      assert.match(read(f), new RegExp(`catalyst-auth-theme\\.css\\?v=${AUTH_CSS_VERSION}\\b`), f);
    }
    assert.match(read("catalyst-auth-theme.css"), new RegExp(`^/\\* Cove sign-in / reset form, v${AUTH_CSS_VERSION}\\.`));
  });
});

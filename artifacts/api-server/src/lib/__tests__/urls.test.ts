import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isPublicHttpUrl } from "../urls";

describe("isPublicHttpUrl", () => {
  it("accepts ordinary public sites", () => {
    for (const u of ["https://example.com", "http://eliss-intro.onslate.in/", "https://8.8.8.8/", "https://sub.domain.co.uk/path?q=1"]) {
      assert.equal(isPublicHttpUrl(u), true, u);
    }
  });

  it("refuses localhost in its spellings", () => {
    for (const u of ["http://localhost/", "http://LOCALHOST:3000/", "http://localhost./", "http://app.localhost/", "http://printer.local/", "http://svc.internal/"]) {
      assert.equal(isPublicHttpUrl(u), false, u);
    }
  });

  it("refuses private, loopback, link-local and reserved IPv4", () => {
    for (const u of [
      "http://127.0.0.1/",
      "http://10.1.2.3/",
      "http://172.16.0.1/",
      "http://172.31.255.255/",
      "http://192.168.0.10/",
      "http://169.254.169.254/latest/meta-data/",
      "http://100.64.0.1/",
      "http://0.0.0.0/",
      "http://224.0.0.1/",
      "http://255.255.255.255/",
    ]) {
      assert.equal(isPublicHttpUrl(u), false, u);
    }
  });

  it("refuses numeric addresses written as one number, hex or octal", () => {
    // The URL parser rewrites these to 127.0.0.1 / 169.254.169.254 before the range check.
    for (const u of ["http://2130706433/", "http://0x7f000001/", "http://0x7f.1/", "http://017700000001/", "http://2852039166/"]) {
      assert.equal(isPublicHttpUrl(u), false, u);
    }
  });

  it("refuses IPv6 literals and non-web schemes", () => {
    for (const u of ["http://[::1]/", "http://[::ffff:127.0.0.1]/", "file:///etc/passwd", "ftp://example.com/", "javascript:alert(1)", "not a url"]) {
      assert.equal(isPublicHttpUrl(u), false, u);
    }
  });

  it("keeps public 172.x outside the private block", () => {
    assert.equal(isPublicHttpUrl("http://172.15.0.1/"), true);
    assert.equal(isPublicHttpUrl("http://172.32.0.1/"), true);
  });
});

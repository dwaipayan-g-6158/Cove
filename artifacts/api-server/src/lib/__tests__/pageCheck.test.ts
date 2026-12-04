import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { allowBrowserRequest, isChallengePage, judgeLoadedPage } from "../pageCheck";

const page = (over: Partial<Parameters<typeof judgeLoadedPage>[0]> = {}) => ({
  status: 200,
  html: "<html><body><h1>Hello</h1><p>A normal page with plenty of words on it.</p></body></html>",
  textLength: 1200,
  mediaCount: 3,
  ...over,
});

describe("isChallengePage", () => {
  it("flags a short Cloudflare interstitial", () => {
    assert.equal(isChallengePage("<title>Just a moment...</title><div id=challenge-platform></div>", 40), true);
  });
  it("flags a short 'verify you are human' page, case-insensitively", () => {
    assert.equal(isChallengePage("<h1>Please VERIFY YOU ARE HUMAN</h1>", 30), true);
  });
  it("does not flag a long article that merely mentions captcha", () => {
    assert.equal(isChallengePage("<article>How captcha systems work ...</article>", 5000), false);
  });
  it("does not flag a short normal page", () => {
    assert.equal(isChallengePage("<h1>Example Domain</h1>", 120), false);
  });
});

describe("judgeLoadedPage", () => {
  it("accepts a normal page", () => {
    assert.equal(judgeLoadedPage(page()), null);
  });
  for (const status of [401, 403, 407, 429]) {
    it(`treats ${status} as blocked`, () => {
      assert.deepEqual(judgeLoadedPage(page({ status })), { reason: "blocked", status });
    });
  }
  for (const status of [404, 410, 500, 503]) {
    it(`treats ${status} as an error page`, () => {
      assert.deepEqual(judgeLoadedPage(page({ status })), { reason: "http_error", status });
    });
  }
  it("treats a 200 bot-check page as blocked", () => {
    const v = judgeLoadedPage(page({ html: "<title>Attention Required! | Cloudflare</title>", textLength: 200 }));
    assert.equal(v?.reason, "blocked");
  });
  it("treats an empty page as blank", () => {
    assert.equal(judgeLoadedPage(page({ html: "<html><body></body></html>", textLength: 0, mediaCount: 0 }))?.reason, "blank");
  });
  it("accepts an image-only page with no text", () => {
    assert.equal(judgeLoadedPage(page({ textLength: 0, mediaCount: 1 })), null);
  });
});

describe("allowBrowserRequest", () => {
  it("allows public http(s) and in-page schemes", () => {
    for (const u of ["https://example.com/a.js", "http://cdn.example.org/x.png", "data:image/png;base64,AAAA", "blob:https://example.com/1", "about:blank"]) {
      assert.equal(allowBrowserRequest(u), true, u);
    }
  });
  it("refuses private addresses and local schemes", () => {
    for (const u of [
      "http://localhost:8080/",
      "http://127.0.0.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://192.168.1.1/",
      "http://10.0.0.5/",
      "http://[::1]/",
      "file:///C:/Windows/win.ini",
      "chrome://settings",
      "ftp://example.com/",
    ]) {
      assert.equal(allowBrowserRequest(u), false, u);
    }
  });
});

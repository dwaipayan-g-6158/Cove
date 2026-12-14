import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { screenshotPreferred } from "../enrich";
import { mergePrefs, pageCaptureAvailable } from "../settings";

describe("realPageCapture setting", () => {
  it("defaults to off", () => {
    assert.equal(mergePrefs({}).realPageCapture, false);
  });

  it("keeps a saved value", () => {
    assert.equal(mergePrefs({ realPageCapture: true }).realPageCapture, true);
  });
});

describe("screenshotPreferred", () => {
  it("explicit request always screenshots first", () => {
    assert.equal(screenshotPreferred({ realPageCapture: false, thumbStyle: "minimal" }, true), true);
  });

  it("real capture on screenshots first even for bulk adds", () => {
    assert.equal(screenshotPreferred({ realPageCapture: true }, undefined), true);
    assert.equal(screenshotPreferred({ realPageCapture: true, thumbStyle: "minimal" }, "if_picture_style"), true);
  });

  it("real capture off falls back to the preview image", () => {
    assert.equal(screenshotPreferred({ realPageCapture: false, thumbStyle: "minimal" }, "if_picture_style"), false);
    assert.equal(screenshotPreferred({ realPageCapture: false, thumbStyle: "picture" }, undefined), false);
    assert.equal(screenshotPreferred({ realPageCapture: false }, false), false);
  });

  it("picture-style tiles still screenshot single adds when capture is off", () => {
    assert.equal(screenshotPreferred({ realPageCapture: false, thumbStyle: "picture" }, "if_picture_style"), true);
  });
});

describe("pageCaptureAvailable", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("is false in production with no browser configured", () => {
    process.env.NODE_ENV = "production";
    delete process.env.BROWSER_WS_ENDPOINT;
    delete process.env.CHROMIUM_PATH;
    assert.equal(pageCaptureAvailable(), false);
  });

  it("is true in production with a SmartBrowz endpoint", () => {
    process.env.NODE_ENV = "production";
    process.env.BROWSER_WS_ENDPOINT = "wss://example.invalid/browser";
    assert.equal(pageCaptureAvailable(), true);
  });

  it("ignores a blank endpoint", () => {
    process.env.NODE_ENV = "production";
    process.env.BROWSER_WS_ENDPOINT = "   ";
    delete process.env.CHROMIUM_PATH;
    assert.equal(pageCaptureAvailable(), false);
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";

// screenshot() with a caller that has already given up must not open a browser. The browser endpoint below refuses connections,
// so a capture that does start answers "unreachable"; one that was dropped from the queue answers "timeout".
process.env["BROWSER_WS_ENDPOINT"] = "ws://127.0.0.1:9/never";
process.env["COVE_DATA"] = "memory";
process.env["LOG_LEVEL"] = "silent";

describe("screenshot queue", () => {
  it("answers timeout without starting a capture when the caller gave up while queued", async () => {
    const { screenshot } = await import("../thumbnails");
    const gone = new AbortController();
    gone.abort();
    assert.deepEqual(await screenshot("https://example.com/", { signal: gone.signal }), { ok: false, reason: "timeout" });
  });

  it("still captures for a caller that did not give up", async () => {
    const { screenshot } = await import("../thumbnails");
    const r = await screenshot("https://example.com/", { signal: new AbortController().signal });
    assert.deepEqual(r, { ok: false, reason: "unreachable" });
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { safariHandoffUrl, handOffToSafari, HANDOFF_WAIT_MS, MAX_LATE_MS, type BrowserEnv, type HandoffHooks } from "./systemBrowser";

const IPHONE_APP: BrowserEnv = {
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  platform: "iPhone",
  maxTouchPoints: 5,
  navigatorStandalone: true,
  displayModeStandalone: true,
};

describe("safariHandoffUrl: only an installed iPhone/iPad app hands links to Safari", () => {
  it("prefixes an https link, keeping query and fragment", () => {
    assert.equal(safariHandoffUrl("https://example.com/a?b=1#c", IPHONE_APP), "x-safari-https://example.com/a?b=1#c");
  });
  it("keeps a Spotlight text fragment", () => {
    assert.equal(safariHandoffUrl("https://example.com/p#:~:text=hello%20world", IPHONE_APP), "x-safari-https://example.com/p#:~:text=hello%20world");
  });
  it("prefixes http links too", () => {
    assert.equal(safariHandoffUrl("http://example.com/", IPHONE_APP), "x-safari-http://example.com/");
  });
  it("leaves other schemes alone", () => {
    for (const u of ["mailto:a@b.com", "javascript:alert(1)", "tel:123", "ftp://example.com", "/relative"]) assert.equal(safariHandoffUrl(u, IPHONE_APP), null, u);
  });
  it("works in the installed app on an iPad that reports itself as a Mac", () => {
    const ipad = { ...IPHONE_APP, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15", platform: "MacIntel", maxTouchPoints: 5 };
    assert.equal(safariHandoffUrl("https://example.com/", ipad), "x-safari-https://example.com/");
  });
  it("does nothing in a normal Safari tab, where links already open as tabs", () => {
    assert.equal(safariHandoffUrl("https://example.com/", { ...IPHONE_APP, navigatorStandalone: false, displayModeStandalone: false }), null);
    assert.equal(safariHandoffUrl("https://example.com/", { ...IPHONE_APP, navigatorStandalone: undefined, displayModeStandalone: false }), null);
  });
  it("does nothing on Android, a Mac, or Windows, even when installed", () => {
    const android = { ...IPHONE_APP, userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36", platform: "Linux armv8l", navigatorStandalone: undefined };
    const mac = { ...IPHONE_APP, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15", platform: "MacIntel", maxTouchPoints: 0 };
    const win = { ...IPHONE_APP, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36", platform: "Win32", maxTouchPoints: 0, navigatorStandalone: undefined };
    for (const e of [android, mac, win]) assert.equal(safariHandoffUrl("https://example.com/", e), null);
  });
});

function fakeHooks() {
  const calls: string[] = [];
  let leave: (() => void) | null = null;
  let timer: (() => void) | null = null;
  let waited = -1;
  let clock = 1000;
  let visible = true;
  const hooks: HandoffHooks = {
    go: (u) => calls.push("go:" + u),
    onLeave: (cb) => { leave = cb; return () => { leave = null; calls.push("unsubscribed"); }; },
    later: (cb, ms) => { timer = cb; waited = ms; },
    now: () => clock,
    isVisible: () => visible,
  };
  return {
    hooks, calls,
    appLeaves: () => leave?.(),
    timerFires: (afterMs = HANDOFF_WAIT_MS) => { clock += afterMs; timer?.(); },
    hide: () => { visible = false; },
    waited: () => waited,
  };
}

describe("handOffToSafari: fall back when the app never leaves", () => {
  it("navigates to the handoff url and waits for the app to go to the background", () => {
    const f = fakeHooks();
    handOffToSafari("x-safari-https://example.com/", () => f.calls.push("fallback"), f.hooks);
    assert.deepEqual(f.calls, ["go:x-safari-https://example.com/"]);
    assert.equal(f.waited(), HANDOFF_WAIT_MS);
  });
  it("opens the link the old way when the app is still in front after the wait", () => {
    const f = fakeHooks();
    handOffToSafari("x-safari-https://example.com/", () => f.calls.push("fallback"), f.hooks);
    f.timerFires();
    assert.deepEqual(f.calls, ["go:x-safari-https://example.com/", "unsubscribed", "fallback"]);
  });
  it("does not open a second copy when Safari took over", () => {
    const f = fakeHooks();
    handOffToSafari("x-safari-https://example.com/", () => f.calls.push("fallback"), f.hooks);
    f.appLeaves();
    f.timerFires();
    assert.deepEqual(f.calls, ["go:x-safari-https://example.com/", "unsubscribed"]);
  });
  it("does not open a copy when the timer only wakes long after the tap (the app was frozen in the background)", () => {
    const f = fakeHooks();
    handOffToSafari("x-safari-https://example.com/", () => f.calls.push("fallback"), f.hooks);
    f.timerFires(HANDOFF_WAIT_MS + MAX_LATE_MS + 1);
    assert.deepEqual(f.calls, ["go:x-safari-https://example.com/", "unsubscribed"]);
  });
  it("still falls back when the timer is a little late", () => {
    const f = fakeHooks();
    handOffToSafari("x-safari-https://example.com/", () => f.calls.push("fallback"), f.hooks);
    f.timerFires(HANDOFF_WAIT_MS + MAX_LATE_MS);
    assert.deepEqual(f.calls, ["go:x-safari-https://example.com/", "unsubscribed", "fallback"]);
  });
  it("does not open a copy when the page is hidden by the time the timer fires", () => {
    const f = fakeHooks();
    handOffToSafari("x-safari-https://example.com/", () => f.calls.push("fallback"), f.hooks);
    f.hide();
    f.timerFires();
    assert.deepEqual(f.calls, ["go:x-safari-https://example.com/", "unsubscribed"]);
  });
});

import { afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import type { Browser } from "puppeteer-core";

process.env["COVE_DATA"] = "memory";
process.env["LOG_LEVEL"] = "silent";

// disconnect() from a remote browser (SmartBrowz) only drops our end: pages opened there stay open unless they are closed first.
const REMOTE = "ws://127.0.0.1:9/never";

function fakeBrowser(pages: Array<{ name: string; hangs?: boolean }>, events: string[], opts: { pagesFail?: boolean } = {}) {
  return {
    pages: async () => {
      if (opts.pagesFail) throw new Error("connection is wedged");
      return pages.map((p) => ({
        close: async () => {
          events.push("close:" + p.name);
          if (p.hangs) await new Promise(() => undefined);
        },
      }));
    },
    disconnect: async () => void events.push("disconnect"),
    close: async () => void events.push("close-browser"),
  } as unknown as Browser;
}

describe("closeBrowser", () => {
  afterEach(() => {
    delete process.env["BROWSER_WS_ENDPOINT"];
    mock.timers.reset();
  });

  it("closes every open page of a remote browser, then disconnects", async () => {
    process.env["BROWSER_WS_ENDPOINT"] = REMOTE;
    const { closeBrowser } = await import("../thumbnails");
    const events: string[] = [];
    await closeBrowser(fakeBrowser([{ name: "a" }, { name: "b" }], events));
    assert.deepEqual([...events].sort(), ["close:a", "close:b", "disconnect"]);
    assert.equal(events.at(-1), "disconnect", "pages are closed before the connection goes");
  });

  it("does not wait forever for a page that will not close", async () => {
    process.env["BROWSER_WS_ENDPOINT"] = REMOTE;
    const { closeBrowser } = await import("../thumbnails");
    mock.timers.enable({ apis: ["setTimeout"] });
    const events: string[] = [];
    const done = closeBrowser(fakeBrowser([{ name: "stuck", hangs: true }, { name: "ok" }], events));
    for (let i = 0; i < 10; i++) await Promise.resolve();
    mock.timers.tick(3_000);
    await done;
    assert.deepEqual([...events].sort(), ["close:ok", "close:stuck", "disconnect"]);
  });

  it("still disconnects when the page list cannot be read", async () => {
    process.env["BROWSER_WS_ENDPOINT"] = REMOTE;
    const { closeBrowser } = await import("../thumbnails");
    const events: string[] = [];
    await closeBrowser(fakeBrowser([{ name: "a" }], events, { pagesFail: true }));
    assert.deepEqual(events, ["disconnect"]);
  });

  it("closes a local browser outright and leaves its pages to it", async () => {
    const { closeBrowser } = await import("../thumbnails");
    const events: string[] = [];
    await closeBrowser(fakeBrowser([{ name: "a" }], events));
    assert.deepEqual(events, ["close-browser"]);
  });
});

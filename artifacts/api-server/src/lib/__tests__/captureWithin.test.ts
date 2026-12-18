import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import type { AddressInfo } from "node:net";

// "Capture page" gives up after its deadline. A capture still queued for a browser slot at that moment must be dropped, not run later
// with nobody listening. The browser endpoint below accepts connections and never answers, so the first two captures hold both slots
// while the third waits; the number of connections the endpoint sees tells whether the third ever started.
process.env["COVE_DATA"] = "memory";
process.env["LOG_LEVEL"] = "silent";

let server: net.Server;
const sockets = new Set<net.Socket>();
let connections = 0;

const until = async (ok: () => boolean, ms: number) => {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
  return ok();
};

describe("captureWithin", () => {
  before(async () => {
    server = net.createServer((s) => {
      connections++;
      sockets.add(s);
      s.on("error", () => undefined);
      s.on("close", () => sockets.delete(s));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    process.env["BROWSER_WS_ENDPOINT"] = "ws://127.0.0.1:" + (server.address() as AddressInfo).port + "/never";
  });
  after(() => {
    for (const s of sockets) s.destroy();
    server.close();
  });

  it("drops a capture that was still queued when the caller gave up, and lets the others carry on", async () => {
    const { captureWithin } = await import("../thumbnails");
    const { DeadlineError } = await import("../deadline");
    const first = captureWithin("https://example.com/one", 60_000);
    const second = captureWithin("https://example.com/two", 60_000);
    // The first connection waits on a lazy import of puppeteer-core, which takes seconds when the whole suite runs at once. The wait
    // ends as soon as the endpoint sees the connection; the limit is only a guard against a hang.
    assert.ok(await until(() => connections === 1, 20_000), "the first two captures are talking to the browser endpoint");

    // Both slots are taken: this one queues, then its caller gives up.
    await assert.rejects(captureWithin("https://example.com/three", 300), (e: unknown) => e instanceof DeadlineError);

    // The endpoint drops the first two; they fail and free their slots. A third that was still queued would now start and connect again.
    for (const s of sockets) s.destroy();
    assert.deepEqual(await first, { ok: false, reason: "unreachable" });
    assert.deepEqual(await second, { ok: false, reason: "unreachable" });
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(connections, 1, "the abandoned capture must not start after the others finish");
  });
});

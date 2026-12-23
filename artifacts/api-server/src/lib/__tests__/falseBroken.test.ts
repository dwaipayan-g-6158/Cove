import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fetchPublic } from "../safeFetch";
import { classify, type FetchResult } from "../fetchPage";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("pages with large response headers", () => {
  it("are read, not rejected (Gemini sends about 30 KB of headers)", async () => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html", "content-security-policy": "a".repeat(32 * 1024) });
      res.end("<title>ok</title>");
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    // fetchPublic refuses local addresses, so only the network target is swapped; its request options are kept.
    globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) => realFetch(local, init)) as typeof fetch;
    try {
      const { res } = await fetchPublic("https://big-headers.example/");
      assert.equal(res.status, 200);
      await res.body?.cancel();
    } finally {
      server.close();
    }
  });
});

const failed = (error: string): FetchResult => ({
  requestedUrl: "https://example.com/",
  finalUrl: "https://example.com/",
  httpStatus: null,
  contentType: null,
  html: null,
  error,
  timedOut: false,
});

describe("connection errors", () => {
  it("marks a link broken only for a known fault", () => {
    for (const e of ["ENOTFOUND", "ECONNREFUSED", "CERT_HAS_EXPIRED", "UNABLE_TO_VERIFY_LEAF_SIGNATURE"]) {
      assert.equal(classify(failed(e), null).status, "broken", e);
    }
  });
  it("does not call a link broken for an error Cove doesn't recognise", () => {
    for (const e of ["UND_ERR_HEADERS_OVERFLOW", "ECONNRESET"]) {
      assert.equal(classify(failed(e), null).status, "unreadable", e);
    }
  });
});

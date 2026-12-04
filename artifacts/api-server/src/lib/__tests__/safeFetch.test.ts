import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { fetchPublic, NotPublicError } from "../safeFetch";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Fake network: each URL maps to a status and optional Location header. Records what was requested. */
function fakeNet(routes: Record<string, { status: number; location?: string }>) {
  const hits: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    hits.push(url);
    assert.equal(init?.redirect, "manual", "fetchPublic must follow redirects itself");
    const r = routes[url];
    if (!r) throw new Error(`unexpected request to ${url}`);
    return new Response(r.status >= 300 && r.status < 400 ? null : "ok", {
      status: r.status,
      headers: r.location ? { location: r.location } : {},
    });
  }) as typeof fetch;
  return hits;
}

describe("fetchPublic", () => {
  it("returns a direct response and its URL", async () => {
    fakeNet({ "https://example.com/": { status: 200 } });
    const { res, url } = await fetchPublic("https://example.com/");
    assert.equal(res.status, 200);
    assert.equal(url, "https://example.com/");
  });

  it("follows public redirects, including relative ones", async () => {
    const hits = fakeNet({
      "https://a.example/": { status: 301, location: "https://b.example/start" },
      "https://b.example/start": { status: 302, location: "/final" },
      "https://b.example/final": { status: 200 },
    });
    const { url } = await fetchPublic("https://a.example/");
    assert.equal(url, "https://b.example/final");
    assert.equal(hits.length, 3);
  });

  it("refuses a redirect to cloud metadata without requesting it", async () => {
    const hits = fakeNet({ "https://evil.example/": { status: 302, location: "http://169.254.169.254/latest/meta-data/" } });
    await assert.rejects(fetchPublic("https://evil.example/"), NotPublicError);
    assert.deepEqual(hits, ["https://evil.example/"]);
  });

  it("refuses a redirect to localhost", async () => {
    fakeNet({ "https://evil.example/": { status: 307, location: "http://localhost:8080/admin" } });
    await assert.rejects(fetchPublic("https://evil.example/"), NotPublicError);
  });

  it("refuses a private starting address", async () => {
    const hits = fakeNet({});
    await assert.rejects(fetchPublic("http://192.168.1.1/"), NotPublicError);
    assert.equal(hits.length, 0);
  });

  it("stops redirect loops", async () => {
    fakeNet({
      "https://loop.example/a": { status: 302, location: "/b" },
      "https://loop.example/b": { status: 302, location: "/a" },
    });
    await assert.rejects(fetchPublic("https://loop.example/a", {}, 5), /too many redirects/);
  });
});

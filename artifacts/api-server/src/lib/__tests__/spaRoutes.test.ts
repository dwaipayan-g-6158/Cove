import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { SPA_ROUTES, isSpaRoute } from "../spa-routes";

// The server answers 404 for a path the app has no page for, so it has to know the app's pages.
// App.tsx is where pages are declared; this keeps the server's list from drifting away from it.
const appSource = fs.readFileSync(new URL("../../../../cove/src/App.tsx", import.meta.url), "utf8");
const declared = [...appSource.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]!);

describe("SPA routes", () => {
  it("lists exactly the pages App.tsx declares", () => {
    assert.ok(declared.length > 20, "found the routes in App.tsx (" + declared.length + ")");
    assert.deepEqual([...SPA_ROUTES].sort(), [...new Set(declared)].sort());
  });

  it("matches the paths a person can open, with and without a trailing slash", () => {
    for (const p of ["/", "/home", "/home/", "/library", "/collections", "/collections/12", "/vault", "/vault/bookmarks", "/vault/bookmarks/7", "/vault/audit", "/vault/users/5", "/s/abc123", "/spotlight", "/welcome", "/recover", "/sign-in", "/sign-in/a/b", "/sign-up", "/invite/xyz"]) {
      assert.equal(isSpaRoute(p), true, p);
    }
  });

  it("matches the way the app's router does: the case of a path does not matter", () => {
    for (const p of ["/Home", "/LIBRARY/", "/Collections/12", "/Vault/Audit", "/S/Abc123"]) assert.equal(isSpaRoute(p), true, p);
  });

  it("reads every page from a string literal, so a route written another way cannot slip past the list above", () => {
    assert.deepEqual([...appSource.matchAll(/<Route\b[^>]*?\bpath=\{/g)].map((m) => m[0]), [], 'a <Route path={…}> is not a literal; write path="…"');
    assert.deepEqual([...appSource.matchAll(/<Route\b[^>]*?\bpath='/g)].map((m) => m[0]), [], "a <Route path='…'> is not read; use double quotes");
  });

  it("does not match paths the app has no page for", () => {
    for (const p of ["/nope", "/home/extra", "/collections/1/2", "/library.php", "/vault/audit/1", "/s", "/s/a/b", "/vault/bookmarks/1/2", "/assets/missing.js", "/homepage"]) {
      assert.equal(isSpaRoute(p), false, p);
    }
  });
});

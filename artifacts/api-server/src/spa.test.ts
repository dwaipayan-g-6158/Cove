import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:http";

// The built web app is served from ./public next to the server. A page the app has no route for answers 404 with the same shell, so
// the app still draws its own "Nothing moored here" page, but crawlers and monitors see the status.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cove-spa-"));
fs.mkdirSync(path.join(dir, "public", "assets"), { recursive: true });
fs.writeFileSync(path.join(dir, "public", "index.html"), "<!doctype html><title>cove shell</title>");
fs.writeFileSync(path.join(dir, "public", "assets", "app-abc123.js"), "export {};");
fs.writeFileSync(path.join(dir, "public", "favicon.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
process.chdir(dir);
Object.assign(process.env, { COVE_DATA: "memory", AUTH_MODE: "dev", DEV_USER_EMAIL: "dev@localhost", SESSION_SECRET: "spa-test-not-a-secret-0123456789", LOG_LEVEL: "silent" });

let server: Server;
let base = "";
const get = async (p: string, method = "GET") => {
  const r = await fetch(base + p, { method });
  return { status: r.status, type: r.headers.get("content-type") ?? "", cache: r.headers.get("cache-control") ?? "", text: await r.text() };
};

describe("serving the web app", () => {
  before(async () => {
    const { default: app } = await import("./app");
    server = app.listen(0);
    await once(server, "listening");
    base = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  });
  after(() => {
    server.closeAllConnections();
    server.close();
    process.chdir(os.tmpdir());
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows can still hold the folder for a moment after the last response; it is in the OS temp directory.
    }
  });

  it("answers 200 with the shell for the app's own pages", async () => {
    for (const p of ["/", "/home", "/home/", "/library", "/collections", "/collections/12", "/vault/bookmarks/3", "/s/abc", "/spotlight", "/sign-in", "/sign-in/x/y", "/welcome"]) {
      const r = await get(p);
      assert.equal(r.status, 200, p);
      assert.match(r.text, /cove shell/, p);
      assert.equal(r.cache, "no-cache", p);
    }
  });

  it("answers 404 with the same shell for a path the app has no page for", async () => {
    for (const p of ["/nope", "/home/extra", "/collections/1/2", "/library.php", "/assets/missing.js"]) {
      const r = await get(p);
      assert.equal(r.status, 404, p);
      assert.match(r.text, /cove shell/, p);
      assert.match(r.type, /html/, p);
    }
    assert.equal((await get("/nope", "HEAD")).status, 404);
  });

  it("still serves real files", async () => {
    const js = await get("/assets/app-abc123.js");
    assert.equal(js.status, 200);
    assert.match(js.cache, /immutable/);
    assert.equal((await get("/favicon.svg")).status, 200);
  });

  it("keeps the API's own 404 and leaves gateway paths alone", async () => {
    const api = await get("/api/nope");
    assert.equal(api.status, 404);
    assert.match(api.type, /json/);
    for (const p of ["/__catalyst/x", "/accounts/x"]) {
      const r = await get(p);
      assert.equal(r.status, 404, p);
      assert.doesNotMatch(r.text, /cove shell/, p);
    }
  });
});

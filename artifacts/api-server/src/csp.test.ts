import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:http";

// The Content-Security-Policy goes out as Report-Only first: browsers list what it would have blocked, and nothing is blocked.
// Enforcing it, and flipping the test.fail in e2e/catalyst-access-sweep.spec.ts, waits until Development shows no violations.
// The app serves ./public/index.html; without it Express answers with its own error page, which carries its own enforcing policy.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cove-csp-"));
fs.mkdirSync(path.join(dir, "public"));
fs.writeFileSync(path.join(dir, "public", "index.html"), "<!doctype html><title>cove shell</title>");
fs.mkdirSync(path.join(dir, "public", "assets"));
fs.writeFileSync(path.join(dir, "public", "assets", "app-abc123.js"), "export {};");
fs.writeFileSync(path.join(dir, "public", "sw.js"), "self.addEventListener('fetch', () => {});");
process.chdir(dir);
Object.assign(process.env, { COVE_DATA: "memory", AUTH_MODE: "dev", DEV_USER_EMAIL: "dev@localhost", SESSION_SECRET: "csp-test-not-a-secret-0123456789", LOG_LEVEL: "silent" });

let server: Server;
let base = "";

const directives = (policy: string) => Object.fromEntries(policy.split(";").map((d) => d.trim().split(/\s+/)).map(([name, ...sources]) => [name!, sources]));

describe("Content-Security-Policy-Report-Only", () => {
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
      // Windows can still hold the folder for a moment; it is in the OS temp directory.
    }
  });

  it("is sent with the pages and is not enforced", async () => {
    for (const p of ["/", "/home", "/nope"]) {
      const r = await fetch(base + p);
      assert.ok(r.headers.get("content-security-policy-report-only"), p + " has the report-only policy");
      assert.equal(r.headers.get("content-security-policy"), null, p + " must not enforce yet");
    }
  });

  it("is not sent with a script, a style sheet or the service worker: it governs documents", async () => {
    for (const p of ["/assets/app-abc123.js", "/sw.js"]) {
      const r = await fetch(base + p);
      assert.equal(r.status, 200, p);
      assert.equal(r.headers.get("content-security-policy-report-only"), null, p);
      assert.equal(r.headers.get("content-security-policy"), null, p + " must not enforce either");
    }
  });

  it("is not added to API answers", async () => {
    const r = await fetch(base + "/api/healthz");
    assert.equal(r.headers.get("content-security-policy-report-only"), null);
    assert.equal(r.headers.get("content-security-policy"), null, "and nothing enforces on an API answer");
  });

  it("allows what the app uses and nothing more for scripts", async () => {
    const d = directives((await fetch(base + "/")).headers.get("content-security-policy-report-only")!);
    assert.deepEqual(d["default-src"], ["'self'"]);
    assert.ok(d["style-src"]!.includes("'unsafe-inline'"), "Tailwind and Radix set style attributes");
    assert.ok(d["style-src"]!.includes("https://fonts.googleapis.com"));
    assert.ok(d["font-src"]!.includes("https://fonts.gstatic.com"));
    // A link's favicon is Google's service or the site's own icon, from any host, so images may come from any https host.
    for (const src of ["'self'", "data:", "blob:", "https:"]) assert.ok(d["img-src"]!.includes(src), "img-src " + src);
    for (const host of ["https://api.iconify.design", "https://api.simplesvg.com", "https://api.unisvg.com"]) assert.ok(d["connect-src"]!.includes(host), "connect-src " + host);
    for (const port of [47615, 47616, 47617]) assert.ok(d["connect-src"]!.includes("http://127.0.0.1:" + port), "the desktop tray app on " + port);
    assert.ok(d["script-src"]!.includes("https://static.zohocdn.com"), "the Catalyst Web SDK");
    assert.ok(!d["script-src"]!.includes("'unsafe-inline'") && !d["script-src"]!.includes("'unsafe-eval'"), "scripts stay strict");
    assert.deepEqual(d["frame-src"], ["'self'"], "the sign-in frame is same-origin");
    assert.deepEqual(d["object-src"], ["'none'"]);
    assert.deepEqual(d["base-uri"], ["'self'"]);
  });
});

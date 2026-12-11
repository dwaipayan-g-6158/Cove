#!/usr/bin/env node
/**
 * Exchange a Zoho Self Client grant code for a refresh token from the terminal (India DC).
 * Prompts for client id, secret and grant code (input hidden), never prints tokens,
 * and writes them to Cove/.secrets/self-client.json (gitignored, mode 0600).
 *
 *   node scripts/zoho-self-client-token.mjs
 */
import { createInterface } from "node:readline";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ACCOUNTS = process.env.ZOHO_ACCOUNTS_URL ?? "https://accounts.zoho.in";
const out = join(dirname(fileURLToPath(import.meta.url)), "..", ".secrets", "self-client.json");

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => { if (s.startsWith(question)) rl.output.write(s); };
    }
    rl.question(question, (answer) => { rl.close(); if (hidden) process.stdout.write("\n"); resolve(answer.trim()); });
  });
}

const client_id = await ask("Self Client ID: ");
const client_secret = await ask("Self Client secret (hidden): ", true);
const code = await ask("Grant code (hidden, use within 3-10 min): ", true);
if (!client_id || !client_secret || !code) { console.error("All three values are required."); process.exit(1); }

const res = await fetch(`${ACCOUNTS}/oauth/v2/token`, {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ grant_type: "authorization_code", client_id, client_secret, code }),
});
const body = await res.json().catch(() => ({}));
if (!res.ok || !body.refresh_token) {
  // Show only Zoho's short error code, never the request values.
  console.error(`Exchange failed (HTTP ${res.status}): ${String(body.error ?? "no refresh_token returned").slice(0, 64)}`);
  console.error("Grant codes are single-use and expire quickly: generate a new one and run again.");
  process.exit(1);
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({
  APP_SELF_CLIENT_ID: client_id,
  APP_SELF_CLIENT_SECRET: client_secret,
  APP_SELF_CLIENT_REFRESH_TOKEN: body.refresh_token,
  scope: body.scope ?? null,
  created_at: new Date().toISOString(),
}, null, 2), { mode: 0o600 });
console.log(`Saved to ${out} (scopes: ${body.scope ?? "not reported"}). No tokens were printed.`);

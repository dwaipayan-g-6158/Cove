// Writes artifacts/api-server/app-config.json (gitignored) for the AppSail deploy.
// A deploy REPLACES all runtime env vars with this file, so every variable lives here.
// Secrets come from .secrets/ (gitignored); nothing secret is printed.
// Usage: node scripts/write-app-config.mjs <appsail-host-without-scheme>
import crypto from "node:crypto";
import fs from "node:fs";

const root = new URL("..", import.meta.url);
const secretsDir = new URL(".secrets/", root);
const selfClient = JSON.parse(fs.readFileSync(new URL("self-client.json", secretsDir), "utf8"));

const appSecretsFile = new URL("app.json", secretsDir);
const appSecrets = fs.existsSync(appSecretsFile) ? JSON.parse(fs.readFileSync(appSecretsFile, "utf8")) : {};
if (!appSecrets.SESSION_SECRET) {
  appSecrets.SESSION_SECRET = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(appSecretsFile, JSON.stringify(appSecrets, null, 2));
}

const host = (process.argv[2] ?? "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");

// Project-specific values live in .secrets/app.json so a new Catalyst project never inherits a
// deleted project's IDs. APP_CATALYST_ZAID comes from https://<host>/__catalyst/sdk/init.js.
const REQUIRED = ["APP_CATALYST_PROJECT_ID", "APP_CATALYST_ZAID", "APP_USER_ROLE_ID", "APP_STRATUS_BUCKET"];
const missing = REQUIRED.filter((k) => !appSecrets[k]);
if (missing.length) throw new Error(`.secrets/app.json is missing: ${missing.join(", ")}`);

const env = {
  NODE_ENV: "production",
  LOG_LEVEL: "info",
  APP_CATALYST_PROJECT_ID: appSecrets.APP_CATALYST_PROJECT_ID,
  APP_CATALYST_ENV: appSecrets.APP_CATALYST_ENV ?? "Development",
  APP_CATALYST_ZAID: appSecrets.APP_CATALYST_ZAID,
  APP_HOST: host,
  // Extra hosts the same service answers on (e.g. cove-<zaid>.development.catalystappsail.in), comma-separated.
  APP_ALT_HOSTS: process.argv.slice(3).map((h) => h.replace(/^https?:\/\//, "").replace(/\/.*$/, "")).join(","),
  APP_USER_ROLE_ID: appSecrets.APP_USER_ROLE_ID,
  APP_FORCE_SECURE_COOKIES: "1",
  APP_STRATUS_BUCKET: appSecrets.APP_STRATUS_BUCKET,
  APP_SELF_CLIENT_ID: selfClient.APP_SELF_CLIENT_ID,
  APP_SELF_CLIENT_SECRET: selfClient.APP_SELF_CLIENT_SECRET,
  APP_SELF_CLIENT_REFRESH_TOKEN: selfClient.APP_SELF_CLIENT_REFRESH_TOKEN,
  SESSION_SECRET: appSecrets.SESSION_SECRET,
  COVE_SUPERADMIN_EMAILS: "dwaipayan.g@zohocorp.com",
  STORAGE_DIR: "/tmp/cove-storage",
  // SmartBrowz Browser Grid CDP endpoint (contains an API key) for page capture; kept in .secrets/app.json.
  BROWSER_WS_ENDPOINT: appSecrets.BROWSER_WS_ENDPOINT,
  // Catalyst QuickML LLM Serving endpoint for the built-in assistant (key kept in .secrets/app.json).
  QUICKML_ENDPOINT_KEY: appSecrets.QUICKML_ENDPOINT_KEY,
  QUICKML_LLM_URL: appSecrets.QUICKML_LLM_URL,
  // Catalyst Cache segment for counters shared across instances (AI daily limit).
  APP_CACHE_SEGMENT_ID: appSecrets.APP_CACHE_SEGMENT_ID,
  // Shared secret the Job Scheduling cron sends to /api/internal/health-sweep.
  COVE_CRON_SECRET: appSecrets.COVE_CRON_SECRET,
};
for (const k of ["BROWSER_WS_ENDPOINT", "QUICKML_ENDPOINT_KEY", "QUICKML_LLM_URL", "APP_CACHE_SEGMENT_ID", "COVE_CRON_SECRET"]) if (!env[k]) delete env[k];
for (const k of Object.keys(env)) if (k.startsWith("X_ZOHO_") || k.includes("CATALYST_PROJECT_ID") && !k.startsWith("APP_")) throw new Error(`reserved key ${k}`);
if (!host) delete env.APP_HOST;
if (!env.APP_ALT_HOSTS) delete env.APP_ALT_HOSTS;

const config = {
  command: "node index.mjs",
  build_path: "./dist",
  stack: "node24",
  memory: 512,
  catalyst_auth: true,
  login_redirect: "/home",
  env_variables: env,
  scripts: {},
};
fs.writeFileSync(new URL("artifacts/api-server/app-config.json", root), JSON.stringify(config, null, 2) + "\n");
console.log("app-config.json written; env keys:", Object.keys(env).join(", "));

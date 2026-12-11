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

const env = {
  NODE_ENV: "production",
  LOG_LEVEL: "info",
  APP_CATALYST_PROJECT_ID: "31210000001765420",
  APP_CATALYST_ENV: "Development",
  // This environment's ZAID (from /__catalyst/sdk/init.js); needed by the Self Client app for invites and boot recovery.
  APP_CATALYST_ZAID: appSecrets.APP_CATALYST_ZAID ?? "50048824983",
  APP_HOST: host,
  APP_USER_ROLE_ID: "31210000001765426",
  APP_FORCE_SECURE_COOKIES: "1",
  APP_STRATUS_BUCKET: "cove-assets",
  APP_SELF_CLIENT_ID: selfClient.APP_SELF_CLIENT_ID,
  APP_SELF_CLIENT_SECRET: selfClient.APP_SELF_CLIENT_SECRET,
  APP_SELF_CLIENT_REFRESH_TOKEN: selfClient.APP_SELF_CLIENT_REFRESH_TOKEN,
  SESSION_SECRET: appSecrets.SESSION_SECRET,
  COVE_SUPERADMIN_EMAILS: "dwaipayan.g@zohocorp.com",
  STORAGE_DIR: "/tmp/cove-storage",
  // SmartBrowz Browser Grid CDP endpoint (contains an API key) for page capture; kept in .secrets/app.json.
  BROWSER_WS_ENDPOINT: appSecrets.BROWSER_WS_ENDPOINT,
};
if (!env.BROWSER_WS_ENDPOINT) delete env.BROWSER_WS_ENDPOINT;
for (const k of Object.keys(env)) if (k.startsWith("X_ZOHO_") || k.includes("CATALYST_PROJECT_ID") && !k.startsWith("APP_")) throw new Error(`reserved key ${k}`);
if (!host) delete env.APP_HOST;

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

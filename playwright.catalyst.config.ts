import { defineConfig, devices } from "@playwright/test";

// Parity checks against a deployed Catalyst AppSail environment.
//   CATALYST_BASE_URL   default: Dev AppSail host
//   CATALYST_STATE_SUPERADMIN / CATALYST_STATE_USER   storageState JSON files from a
//   real Zoho sign-in (kept in .secrets/, never committed). Signed-in specs skip without them.
export default defineConfig({
  testDir: "./e2e",
  testMatch: /catalyst-.*\.spec\.ts/,
  timeout: 60_000,
  retries: 1,
  reporter: "list",
  use: {
    baseURL: process.env.CATALYST_BASE_URL ?? "https://cove-50048971132.development.catalystappsail.in",
    trace: "retain-on-failure",
    serviceWorkers: "block",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});

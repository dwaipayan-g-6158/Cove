import { defineConfig, devices } from "@playwright/test";

// UI checks against the running dev server (`COVE_DATA=memory AUTH_MODE=dev pnpm dev`).
// The API must be in dev sign-in mode so no sign-in is needed.
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  // A page's script is compiled by the dev server the first time it is opened, which can take seconds with several workers on a fresh server.
  expect: { timeout: 10_000 },
  retries: 0,
  reporter: "list",
  use: {
    baseURL: process.env.COVE_URL ?? "http://localhost:5173",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "pwa-mobile", use: { ...devices["Pixel 7"] }, testMatch: /layout\.spec\.ts/ },
  ],
});

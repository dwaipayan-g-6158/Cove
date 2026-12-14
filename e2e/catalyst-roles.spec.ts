import { expect, test } from "@playwright/test";
import fs from "node:fs";

// Role checks with real Zoho sessions (storageState files, see playwright.catalyst.config.ts).
const SUPER = process.env.CATALYST_STATE_SUPERADMIN;
const USER = process.env.CATALYST_STATE_USER;
const has = (p?: string) => !!p && fs.existsSync(p);

test.describe("superadmin", () => {
  test.skip(!has(SUPER), "CATALYST_STATE_SUPERADMIN not set");
  test.use({ storageState: SUPER });

  test("is activated superadmin and can open the vault", async ({ page }) => {
    await page.goto("/home");
    const me = await (await page.request.get("/api/me")).json();
    expect(me.isSuperadmin).toBe(true);
    expect((await page.request.get("/api/vault/overview")).status()).toBe(200);
    await page.goto("/vault");
    await expect(page).toHaveURL(/\/vault/);
  });
});

test.describe("regular user", () => {
  test.skip(!has(USER), "CATALYST_STATE_USER not set");
  test.use({ storageState: USER });

  test("is not superadmin and the vault is hidden", async ({ page }) => {
    await page.goto("/home");
    const me = await (await page.request.get("/api/me")).json();
    expect(me.activated).toBe(true);
    expect(me.isSuperadmin).toBe(false);
    expect((await page.request.get("/api/vault/overview")).status()).toBe(404);
    await page.goto("/vault");
    await expect(page).toHaveURL(/\/home/);
  });

  test("cannot see another user's groups", async ({ page }) => {
    await page.goto("/home");
    const groups = await (await page.request.get("/api/groups")).json();
    const names = (Array.isArray(groups) ? groups : groups.groups ?? []).map((g: { name: string }) => g.name);
    expect(names).not.toContain("Parity Test");
  });
});

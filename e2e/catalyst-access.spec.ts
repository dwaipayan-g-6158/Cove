import fs from "node:fs";
import { expect, test } from "@playwright/test";

// Open-to-Zoho access rules: @zohocorp.com plus one test exception; invites are gone.
const REFUSAL = "Cove only accepts @zohocorp.com email addresses.";

test.describe("Access rules (anonymous)", () => {
  for (const email of ["someone@gmail.com", "other@zohotest.com", "dwaipayan@zohotest.com", "x@zohocorp.com.evil.io"]) {
    test(`join refuses ${email}`, async ({ request }) => {
      const res = await request.post("/api/auth/join", { data: { email } });
      expect(res.status()).toBe(400);
      expect(JSON.stringify(await res.json())).toContain(REFUSAL);
    });
  }

  test("join rejects a missing email", async ({ request }) => {
    const res = await request.post("/api/auth/join", { data: {} });
    expect(res.status()).toBeGreaterThanOrEqual(400);
    expect(res.status()).toBeLessThan(500);
  });

  test("public invite check is no longer public", async ({ request }) => {
    // Unknown /api paths hit the sign-in check first, so anonymous callers get 401.
    expect([401, 404]).toContain((await request.get("/api/invites/check/abc123")).status());
  });

  test("sign-in page shows the join form and no invite wording", async ({ page }) => {
    await page.goto("/home");
    await expect(page.getByText(/Join with your Zoho email/i)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/invite only|invite-only/i)).toHaveCount(0);
  });

  test("join form refuses a non-Zoho address in the UI", async ({ page }) => {
    await page.goto("/home");
    await page.getByTestId("button-open-join").click();
    await page.getByTestId("input-join-email").fill("someone@gmail.com");
    await page.getByTestId("form-join").locator('button[type="submit"]').click();
    await expect(page.getByText(REFUSAL)).toBeVisible({ timeout: 15_000 });
  });

  test("old /invite links land on sign-in", async ({ page }) => {
    await page.goto("/invite/old-code");
    await expect(page.getByText(/Join with your Zoho email/i)).toBeVisible({ timeout: 20_000 });
  });
});

const USER = process.env.CATALYST_STATE_USER ?? "";
test.describe("Test-exception account (signed in)", () => {
  test.skip(!USER || !fs.existsSync(USER), "CATALYST_STATE_USER not set");
  test.use({ storageState: USER });

  test("is activated without an invite and settings has no Invites", async ({ page }) => {
    await page.goto("/settings");
    const me = await (await page.request.get("/api/me")).json();
    expect(me.activated).toBe(true);
    expect(JSON.stringify(me)).not.toMatch(/invite/i);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("link", { name: /^Invites$/ })).toHaveCount(0);
    await expect(page.locator('[data-testid="button-create-invite"]')).toHaveCount(0);
  });

  test("invite API routes return 404", async ({ page }) => {
    await page.goto("/home");
    expect((await page.request.get("/api/invites")).status()).toBe(404);
    expect((await page.request.get("/api/invites/check/abc123")).status()).toBe(404);
    expect((await page.request.post("/api/invites", { data: { email: "a@zohocorp.com" } })).status()).toBe(404);
  });
});

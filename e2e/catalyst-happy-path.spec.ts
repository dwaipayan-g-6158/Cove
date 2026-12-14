import { expect, test } from "@playwright/test";
import fs from "node:fs";

// Happy path for a signed-in user: every route renders, then group + dial CRUD via the API.
const STATE = process.env.CATALYST_STATE_USER ?? process.env.CATALYST_STATE_SUPERADMIN;
const ROUTES = ["/home", "/inbox", "/library", "/collections", "/rediscover", "/health", "/assistant", "/import", "/restore", "/settings"];

test.skip(!STATE || !fs.existsSync(STATE), "no signed-in storageState");
test.use({ storageState: STATE });

test("signed-in routes render without server errors", async ({ page }) => {
  const bad: string[] = [];
  page.on("response", (r) => {
    if (r.url().includes("/api/") && r.status() >= 500) bad.push(`${r.status()} ${r.url()}`);
  });
  for (const route of ROUTES) {
    await page.goto(route);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("main, [role=main], h1").first()).toBeVisible();
  }
  expect(bad).toEqual([]);
});

test("group and dial create / edit / delete", async ({ page }) => {
  await page.goto("/home");
  const api = page.request;
  const g = await api.post("/api/groups", { data: { name: `E2E ${Date.now()}` } });
  expect(g.status()).toBe(201);
  const group = await g.json();

  const d = await api.post("/api/dials", { data: { url: "https://example.com", title: "Example", groupId: group.id } });
  expect(d.status()).toBe(201);
  const dial = await d.json();

  expect((await api.patch(`/api/dials/${dial.id}`, { data: { title: "Example edited" } })).status()).toBe(200);
  expect((await api.delete(`/api/dials/${dial.id}`)).status()).toBe(204);
  expect([200, 204]).toContain((await api.delete(`/api/groups/${group.id}`)).status());
});

test("settings round-trip including realPageCapture", async ({ page }) => {
  await page.goto("/settings");
  const before = await (await page.request.get("/api/settings")).json();
  const r = await page.request.patch("/api/settings", { data: { realPageCapture: !before.realPageCapture } });
  expect(r.status()).toBe(200);
  expect((await r.json()).realPageCapture).toBe(!before.realPageCapture);
  await page.request.patch("/api/settings", { data: { realPageCapture: before.realPageCapture } });
});

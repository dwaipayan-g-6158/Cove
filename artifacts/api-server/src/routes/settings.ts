import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import { apiTokensTable, db, userSettingsTable } from "@workspace/db";
import { CreateApiTokenBody, SetAiKeyBody, UpdateSettingsBody } from "@workspace/api-zod";
import { decryptSecret, encryptSecret, randomString, sha256 } from "../lib/crypto";
import { idParam, notFound, validate } from "../lib/http";
import { AiError, chatComplete, keyHint, type ChatProvider } from "../lib/ai";
import { FOCUS_CATEGORIES, aiStatus, getSettingsRow, mergePrefs, resolveBlocklist, serializeSettings } from "../lib/settings";
import { uid } from "../middlewares/auth";

const router: IRouter = Router();

router.get("/settings", async (req, res) => {
  res.json(serializeSettings(await getSettingsRow(uid(req))));
});

function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

router.patch("/settings", async (req, res) => {
  const body = validate(UpdateSettingsBody, req.body, res);
  if (!body) return;
  if (body.timezone !== undefined && !validTimezone(body.timezone)) {
    res.status(400).json({ error: "Unknown timezone." });
    return;
  }
  const row = await getSettingsRow(uid(req));
  const next = mergePrefs({ ...(row.prefs ?? {}), ...body });
  next.focus.customSites = next.focus.customSites.map((s) => s.trim()).filter(Boolean).slice(0, 200);
  const [updated] = await db
    .update(userSettingsTable)
    .set({ prefs: next as unknown as Record<string, unknown> })
    .where(eq(userSettingsTable.userId, uid(req)))
    .returning();
  res.json(serializeSettings(updated!));
});

router.put("/settings/ai-key", async (req, res) => {
  const body = validate(SetAiKeyBody, req.body, res);
  if (!body) return;
  await getSettingsRow(uid(req));
  const key = body.apiKey.trim();
  const [updated] = await db
    .update(userSettingsTable)
    .set({ aiProvider: body.provider, aiModel: body.model?.trim() || null, aiKeyEncrypted: encryptSecret(key), aiKeyHint: keyHint(key) })
    .where(eq(userSettingsTable.userId, uid(req)))
    .returning();
  res.json(aiStatus(updated!));
});

router.delete("/settings/ai-key", async (req, res) => {
  await getSettingsRow(uid(req));
  const [updated] = await db
    .update(userSettingsTable)
    .set({ aiProvider: null, aiModel: null, aiKeyEncrypted: null, aiKeyHint: null })
    .where(eq(userSettingsTable.userId, uid(req)))
    .returning();
  res.json(aiStatus(updated!));
});

router.post("/settings/ai-key/test", async (req, res) => {
  const row = await getSettingsRow(uid(req));
  if (!row.aiKeyEncrypted || row.aiProvider !== "anthropic") {
    res.json({ ok: false, message: "No key saved yet." });
    return;
  }
  try {
    const reply = await chatComplete({
      provider: row.aiProvider as ChatProvider,
      apiKey: decryptSecret(row.aiKeyEncrypted),
      model: row.aiModel,
      system: "You are a connectivity check. Reply with the single word OK.",
      messages: [{ role: "user", content: "Ping" }],
      maxTokens: 10,
    });
    res.json({ ok: true, message: `Connected. The model answered “${reply.slice(0, 40) || "OK"}”.` });
  } catch (err) {
    res.json({ ok: false, message: err instanceof AiError ? err.message : "Could not reach the AI provider." });
  }
});

router.get("/focus/categories", (_req, res) => {
  res.json(FOCUS_CATEGORIES);
});

router.get("/focus/blocklist", async (req, res) => {
  const row = await getSettingsRow(uid(req));
  res.json(resolveBlocklist(mergePrefs(row.prefs)));
});

// ---------------------------------------------------------------- personal tokens

const serializeToken = (t: typeof apiTokensTable.$inferSelect) => ({
  id: t.id,
  name: t.name,
  prefix: t.prefix,
  lastUsedAt: t.lastUsedAt,
  createdAt: t.createdAt,
});

router.get("/tokens", async (req, res) => {
  const rows = await db.select().from(apiTokensTable).where(eq(apiTokensTable.userId, uid(req))).orderBy(desc(apiTokensTable.createdAt));
  res.json(rows.map(serializeToken));
});

router.post("/tokens", async (req, res) => {
  const body = validate(CreateApiTokenBody, req.body, res);
  if (!body) return;
  const secret = `cove_${randomString(40)}`;
  const [t] = await db
    .insert(apiTokensTable)
    .values({ userId: uid(req), name: body.name.trim(), prefix: `${secret.slice(0, 9)}…`, tokenHash: sha256(secret) })
    .returning();
  res.status(201).json({ token: serializeToken(t!), secret });
});

router.delete("/tokens/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const deleted = await db
    .delete(apiTokensTable)
    .where(and(eq(apiTokensTable.id, id), eq(apiTokensTable.userId, uid(req))))
    .returning({ id: apiTokensTable.id });
  if (!deleted.length) return notFound(res, "Token not found");
  res.status(204).end();
});

export default router;

import { Router, type IRouter } from "express";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { aiConversationsTable, aiMessagesTable, db, groupsTable, type Dial } from "@workspace/db";
import { CreateConversationBody, SendChatMessageBody } from "@workspace/api-zod";
import { decryptSecret } from "../lib/crypto";
import { idParam, notFound, unlockTokenOf, validate } from "../lib/http";
import { AiError, chatComplete, type ChatProvider } from "../lib/ai";
import { serializeDials, type DialDTO } from "../lib/library";
import { parseQuery, rankDials } from "../lib/search";
import { getSettingsRow } from "../lib/settings";
import { uid } from "../middlewares/auth";
import { loadVisibleDials } from "./library";

const router: IRouter = Router();
const DEFAULT_TITLE = "New chat";
const CONTEXT_DIALS = 40;

type ConversationRow = typeof aiConversationsTable.$inferSelect;
type MessageRow = typeof aiMessagesTable.$inferSelect;

async function ownedConversation(userId: string, id: number) {
  const [c] = await db
    .select()
    .from(aiConversationsTable)
    .where(and(eq(aiConversationsTable.id, id), eq(aiConversationsTable.userId, userId)));
  return c;
}

async function messageCounts(ids: number[]) {
  if (!ids.length) return new Map<number, number>();
  const rows = await db
    .select({ id: aiMessagesTable.conversationId, n: sql<number>`count(*)::int` })
    .from(aiMessagesTable)
    .where(inArray(aiMessagesTable.conversationId, ids))
    .groupBy(aiMessagesTable.conversationId);
  return new Map(rows.map((r) => [r.id, Number(r.n)]));
}

const serializeConversation = (c: ConversationRow, count: number) => ({
  id: c.id,
  title: c.title,
  messageCount: count,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

/** Serialize messages, resolving cited dials the user can currently see. */
async function serializeMessages(messages: MessageRow[], visible: Map<number, Dial>) {
  const allIds = [...new Set(messages.flatMap((m) => m.citedDialIds))].filter((id) => visible.has(id));
  const dtos = await serializeDials(allIds.map((id) => visible.get(id)!));
  const byId = new Map<number, DialDTO>(dtos.map((d) => [d.id, d]));
  return messages.map((m) => ({
    id: m.id,
    role: m.role as "user" | "assistant",
    content: m.content,
    createdAt: m.createdAt,
    citedDials: m.citedDialIds.map((id) => byId.get(id)).filter((d): d is DialDTO => !!d),
  }));
}

router.get("/ai/conversations", async (req, res) => {
  const rows = await db
    .select()
    .from(aiConversationsTable)
    .where(eq(aiConversationsTable.userId, uid(req)))
    .orderBy(desc(aiConversationsTable.updatedAt));
  const counts = await messageCounts(rows.map((r) => r.id));
  res.json(rows.map((r) => serializeConversation(r, counts.get(r.id) ?? 0)));
});

router.post("/ai/conversations", async (req, res) => {
  const body = validate(CreateConversationBody, req.body, res);
  if (!body) return;
  const [c] = await db
    .insert(aiConversationsTable)
    .values({ userId: uid(req), title: body.title?.trim() || DEFAULT_TITLE })
    .returning();
  res.status(201).json(serializeConversation(c!, 0));
});

router.get("/ai/conversations/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const c = await ownedConversation(uid(req), id);
  if (!c) return notFound(res, "Conversation not found");
  const messages = await db
    .select()
    .from(aiMessagesTable)
    .where(eq(aiMessagesTable.conversationId, id))
    .orderBy(asc(aiMessagesTable.createdAt), asc(aiMessagesTable.id));
  const { dials } = await loadVisibleDials(uid(req), unlockTokenOf(req));
  res.json({
    conversation: serializeConversation(c, messages.length),
    messages: await serializeMessages(messages, new Map(dials.map((d) => [d.id, d]))),
  });
});

router.delete("/ai/conversations/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const c = await ownedConversation(uid(req), id);
  if (!c) return notFound(res, "Conversation not found");
  await db.delete(aiConversationsTable).where(eq(aiConversationsTable.id, id));
  res.status(204).end();
});

function fmtDate(d: Date | null): string {
  return d ? d.toISOString().slice(0, 10) : "never";
}

function dialLine(d: Dial, groupName: string | null): string {
  const bits = [
    `[[dial:${d.id}]] "${d.title}"`,
    d.url,
    groupName ? `group: ${groupName}` : null,
    [d.category, d.contentType].filter(Boolean).join(" / ") || null,
    d.tags.length ? `tags: ${d.tags.join(", ")}` : null,
    `saved ${fmtDate(d.createdAt)}`,
    `opened ${d.visitCount}x, last ${fmtDate(d.lastVisitedAt)}`,
    d.healthStatus !== "ok" && d.healthStatus !== "unchecked" ? `health: ${d.healthStatus}` : null,
    d.description ? `about: ${d.description.slice(0, 160)}` : null,
    d.notes ? `my note: ${d.notes.slice(0, 300)}` : null,
    d.inbox ? "in inbox (not sorted yet)" : null,
  ];
  return `- ${bits.filter(Boolean).join(" | ")}`;
}

/** Choose the saved links most relevant to the question, plus a library overview. */
function buildContext(question: string, dials: Dial[], groups: Map<number, string>): { text: string } {
  const parsed = parseQuery(question);
  const ranked = rankDials(dials, parsed, null).map((r) => r.dial);
  const chosen = new Map<number, Dial>();
  for (const d of ranked.slice(0, CONTEXT_DIALS)) chosen.set(d.id, d);
  if (chosen.size < 15) {
    const fill = [...dials].sort((a, b) => b.visitCount - a.visitCount || b.createdAt.getTime() - a.createdAt.getTime());
    for (const d of fill) {
      if (chosen.size >= 25) break;
      chosen.set(d.id, d);
    }
  }
  const tagCounts = new Map<string, number>();
  for (const d of dials) for (const t of d.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  const topTags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 25)
    .map(([t, n]) => `${t} (${n})`)
    .join(", ");
  const groupCounts = new Map<string, number>();
  for (const d of dials) {
    const g = d.groupId !== null ? groups.get(d.groupId) : null;
    if (g) groupCounts.set(g, (groupCounts.get(g) ?? 0) + 1);
  }
  const text = [
    `Library overview: ${dials.length} saved links.`,
    `Groups: ${[...groupCounts.entries()].map(([g, n]) => `${g} (${n})`).join(", ") || "none"}.`,
    `Most used tags: ${topTags || "none"}.`,
    "",
    `Saved links most relevant to the question (${chosen.size} of ${dials.length}):`,
    ...[...chosen.values()].map((d) => dialLine(d, d.groupId !== null ? (groups.get(d.groupId) ?? null) : null)),
  ].join("\n");
  return { text };
}

router.post("/ai/conversations/:id/messages", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const body = validate(SendChatMessageBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const conv = await ownedConversation(userId, id);
  if (!conv) return notFound(res, "Conversation not found");
  const settings = await getSettingsRow(userId);
  if (!settings.aiKeyEncrypted || settings.aiProvider !== "anthropic") {
    res.status(409).json({ error: "Add your Claude key in Settings → AI to use the assistant." });
    return;
  }

  const { dials } = await loadVisibleDials(userId, unlockTokenOf(req));
  const groupRows = await db.select({ id: groupsTable.id, name: groupsTable.name }).from(groupsTable).where(eq(groupsTable.userId, userId));
  const groups = new Map(groupRows.map((g) => [g.id, g.name]));
  const history = await db
    .select()
    .from(aiMessagesTable)
    .where(eq(aiMessagesTable.conversationId, id))
    .orderBy(desc(aiMessagesTable.createdAt), desc(aiMessagesTable.id))
    .limit(12);
  history.reverse();

  const context = buildContext(body.content, dials, groups);
  const today = new Date().toISOString().slice(0, 10);
  const system = [
    "You are the assistant inside Cove, a personal bookmark and speed-dial app. You help the user find, understand and organise links they have saved.",
    `Today is ${today}.`,
    "Answer using the user's saved links listed below. When you refer to a saved link, write its marker exactly, e.g. [[dial:42]]. The app turns each marker into a clickable link showing the title, so don't repeat the title or URL next to it.",
    "Only use markers for ids that appear in the list. If the library has nothing relevant, say so plainly; you may then answer from general knowledge, clearly marked as not from their library.",
    "Be concise. Use short paragraphs or bullet lists in Markdown. Never invent links.",
    "",
    context.text,
  ].join("\n");

  let answer: string;
  try {
    answer = await chatComplete({
      provider: settings.aiProvider as ChatProvider,
      apiKey: decryptSecret(settings.aiKeyEncrypted),
      model: settings.aiModel,
      system,
      messages: [...history.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })), { role: "user", content: body.content }],
    });
  } catch (err) {
    if (err instanceof AiError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    throw err;
  }

  const visible = new Map(dials.map((d) => [d.id, d]));
  const cited: number[] = [];
  const rendered = (answer || "I couldn't produce an answer this time. Please try again.").replace(/\[\[dial:(\d+)\]\]/g, (_m, raw: string) => {
    const d = visible.get(Number(raw));
    if (!d) return "";
    if (!cited.includes(d.id)) cited.push(d.id);
    return `[${d.title.replace(/[[\]]/g, "")}](${d.url})`;
  });

  const now = new Date();
  const [userMsg, assistantMsg] = await db.transaction(async (tx) => {
    const [u] = await tx.insert(aiMessagesTable).values({ conversationId: id, role: "user", content: body.content, createdAt: now }).returning();
    const [a] = await tx
      .insert(aiMessagesTable)
      .values({ conversationId: id, role: "assistant", content: rendered, citedDialIds: cited, createdAt: new Date(now.getTime() + 1) })
      .returning();
    await tx
      .update(aiConversationsTable)
      .set({
        updatedAt: new Date(),
        ...(conv.title === DEFAULT_TITLE && !history.length ? { title: body.content.replace(/\s+/g, " ").trim().slice(0, 60) } : {}),
      })
      .where(eq(aiConversationsTable.id, id));
    return [u!, a!];
  });
  const [u, a] = await serializeMessages([userMsg, assistantMsg], visible);
  res.json({ userMessage: u, assistantMessage: a });
});

export default router;

import { Router, type IRouter } from "express";
import { ai as aiRepo, currentStore, T, q as zq, type ConversationRow, type MessageRow } from "@workspace/datastore";
import { CreateConversationBody, SendChatMessageBody } from "@workspace/api-zod";
import { decryptSecret } from "../lib/crypto";
import { notFound, rowIdParam, unlockTokenOf, validate } from "../lib/http";
import { AiError, chatComplete, type ChatProvider, type ChatTurn } from "../lib/ai";
import { QuickmlError, dailyLimit, quickmlComplete, quickmlConfigured, takeQuota } from "../lib/quickml";
import { serializeDials, type Dial, type DialDTO } from "../lib/library";
import { parseQuery, rankDials } from "../lib/search";
import { getSettingsRow } from "../lib/settings";
import { uid } from "../middlewares/auth";
import { loadVisibleDials } from "./library";

const router: IRouter = Router();
const DEFAULT_TITLE = "New chat";
const CONTEXT_DIALS = 40;

async function ownedConversation(userId: string, id: string) {
  return (await aiRepo.owned(currentStore(), userId, id)) ?? undefined;
}

const serializeConversation = (c: ConversationRow, count: number) => ({
  id: c.id,
  title: c.title,
  messageCount: count,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

/** Serialize messages, resolving cited dials the user can currently see. */
async function serializeMessages(messages: MessageRow[], visible: Map<string, Dial>) {
  const allIds = [...new Set(messages.flatMap((m) => m.citedDialIds))].filter((id) => visible.has(id));
  const dtos = await serializeDials(allIds.map((id) => visible.get(id)!));
  const byId = new Map<string, DialDTO>(dtos.map((d) => [d.id, d]));
  return messages.map((m) => ({
    id: m.id,
    role: m.role as "user" | "assistant",
    content: m.content,
    createdAt: m.createdAt,
    citedDials: m.citedDialIds.map((id) => byId.get(id)).filter((d): d is DialDTO => !!d),
  }));
}

router.get("/ai/conversations", async (req, res) => {
  const st = currentStore();
  const rows = await aiRepo.list(st, uid(req));
  const counts = await aiRepo.messageCounts(st, uid(req));
  res.json(rows.map((r) => serializeConversation(r, counts.get(r.id) ?? 0)));
});

router.post("/ai/conversations", async (req, res) => {
  const body = validate(CreateConversationBody, req.body, res);
  if (!body) return;
  const c = await aiRepo.create(currentStore(), uid(req), body.title?.trim() || DEFAULT_TITLE);
  res.status(201).json(serializeConversation(c, 0));
});

router.get("/ai/conversations/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const c = await ownedConversation(uid(req), id);
  if (!c) return notFound(res, "Conversation not found");
  const messages = await aiRepo.messages(currentStore(), uid(req), id);
  const { dials } = await loadVisibleDials(uid(req), unlockTokenOf(req));
  res.json({
    conversation: serializeConversation(c, messages.length),
    messages: await serializeMessages(messages, new Map(dials.map((d) => [d.id, d]))),
  });
});

router.delete("/ai/conversations/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const c = await ownedConversation(uid(req), id);
  if (!c) return notFound(res, "Conversation not found");
  await aiRepo.remove(currentStore(), uid(req), id);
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
function buildContext(question: string, dials: Dial[], groups: Map<string, string>): { text: string } {
  const parsed = parseQuery(question);
  const ranked = rankDials(dials, parsed, null).map((r) => r.dial);
  const chosen = new Map<string, Dial>();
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
  const id = rowIdParam(req, res);
  if (!id) return;
  const body = validate(SendChatMessageBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const conv = await ownedConversation(userId, id);
  if (!conv) return notFound(res, "Conversation not found");
  const settings = await getSettingsRow(userId);
  const ownKey = !!settings.aiKeyEncrypted && settings.aiProvider === "anthropic";
  if (!ownKey && !quickmlConfigured()) {
    res.status(409).json({ error: "Add your Claude key in Settings → AI to use the assistant." });
    return;
  }
  if (!ownKey && !(await takeQuota(userId))) {
    res.status(429).json({ error: `You've reached today's limit of ${dailyLimit()} built-in AI questions. Add your own Claude key in Settings → AI for more.` });
    return;
  }

  const { dials } = await loadVisibleDials(userId, unlockTokenOf(req));
  const st = currentStore();
  const groupRows = await st.select(T.groups, `user_key = ${zq(userId)}`);
  const groups = new Map(groupRows.map((g) => [String(g.id), String(g.group_name ?? "")]));
  const history = (await aiRepo.messages(st, userId, id)).slice(-12);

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

  const turns: ChatTurn[] = [...history.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })), { role: "user", content: body.content }];
  let answer: string;
  try {
    answer = ownKey
      ? await chatComplete({
          provider: settings.aiProvider as ChatProvider,
          apiKey: decryptSecret(settings.aiKeyEncrypted!),
          model: settings.aiModel,
          system,
          messages: turns,
        })
      : await quickmlComplete(system, turns.slice(-6));
  } catch (err) {
    if (err instanceof AiError || err instanceof QuickmlError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    throw err;
  }

  const visible = new Map(dials.map((d) => [d.id, d]));
  const cited: string[] = [];
  const rendered = (answer || "I couldn't produce an answer this time. Please try again.").replace(/\[\[dial:(\d+)\]\]/g, (_m, raw: string) => {
    const d = visible.get(raw);
    if (!d) return "";
    if (!cited.includes(d.id)) cited.push(d.id);
    return `[${d.title.replace(/[[\]]/g, "")}](${d.url})`;
  });

  const now = new Date();
  // No transactions in Data Store: write both messages, then bump the conversation.
  const userMsg = await aiRepo.addMessage(st, userId, { conversationId: id, role: "user", content: body.content, createdAt: now });
  const assistantMsg = await aiRepo.addMessage(st, userId, {
    conversationId: id,
    role: "assistant",
    content: rendered,
    citedDialIds: cited,
    createdAt: new Date(now.getTime() + 1),
  });
  await aiRepo.touch(st, id, conv.title === DEFAULT_TITLE && !history.length ? body.content.replace(/\s+/g, " ").trim().slice(0, 60) : undefined);
  const [u, a] = await serializeMessages([userMsg, assistantMsg], visible);
  res.json({ userMessage: u, assistantMessage: a });
});

export default router;

import type { Store } from "../client";
import { id, q } from "../zcql";
import { T } from "../tables";

type Raw = Record<string, unknown>;
const d = (v: unknown): Date => (v ? new Date(String(v)) : new Date(0));

export type ConversationRow = { id: string; userId: string; title: string; createdAt: Date; updatedAt: Date };
export type MessageRow = { id: string; conversationId: string; role: string; content: string; citedDialIds: string[]; createdAt: Date };

const toConv = (r: Raw): ConversationRow => ({
  id: String(r.id), userId: String(r.user_key), title: String(r.title ?? ""), createdAt: d(r.created_at), updatedAt: d(r.updated_at),
});
const toMsg = (r: Raw): MessageRow => ({
  id: String(r.id),
  conversationId: String(r.conversation_id),
  role: String(r.msg_role),
  content: String(r.content ?? ""),
  citedDialIds: Array.isArray(r.cited_dial_ids) ? (r.cited_dial_ids as unknown[]).map(String) : [],
  createdAt: d(r.created_at),
});

/** Oldest first, ties broken by ROWID. */
const chrono = (a: MessageRow, b: MessageRow) =>
  a.createdAt.getTime() - b.createdAt.getTime() || (BigInt(a.id) < BigInt(b.id) ? -1 : 1);

export const ai = {
  async owned(st: Store, userKey: string, convId: string): Promise<ConversationRow | null> {
    const r = await st.first(T.aiConversations, `ROWID = ${id(convId)} AND user_key = ${q(userKey)}`);
    return r ? toConv(r) : null;
  },
  async list(st: Store, userKey: string): Promise<ConversationRow[]> {
    return (await st.select(T.aiConversations, `user_key = ${q(userKey)}`)).map(toConv).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  },
  async create(st: Store, userKey: string, title: string): Promise<ConversationRow> {
    const now = new Date();
    return toConv(await st.insert(T.aiConversations, { user_key: userKey, title: title.slice(0, 9000), created_at: now, updated_at: now }));
  },
  async touch(st: Store, convId: string, title?: string): Promise<void> {
    await st.update(T.aiConversations, convId, { updated_at: new Date(), ...(title !== undefined ? { title } : {}) });
  },
  async remove(st: Store, userKey: string, convId: string): Promise<void> {
    await st.remove(T.aiMessages, `user_key = ${q(userKey)} AND conversation_id = ${id(convId)}`);
    await st.remove(T.aiConversations, `ROWID = ${id(convId)} AND user_key = ${q(userKey)}`);
  },
  async messages(st: Store, userKey: string, convId: string): Promise<MessageRow[]> {
    return (await st.select(T.aiMessages, `user_key = ${q(userKey)} AND conversation_id = ${id(convId)}`)).map(toMsg).sort(chrono);
  },
  async messageCounts(st: Store, userKey: string): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    for (const r of await st.select(T.aiMessages, `user_key = ${q(userKey)}`)) {
      const c = String(r.conversation_id);
      out.set(c, (out.get(c) ?? 0) + 1);
    }
    return out;
  },
  async addMessage(
    st: Store,
    userKey: string,
    v: { conversationId: string; role: "user" | "assistant"; content: string; citedDialIds?: string[]; createdAt: Date },
  ): Promise<MessageRow> {
    return toMsg(
      await st.insert(T.aiMessages, {
        user_key: userKey,
        conversation_id: v.conversationId,
        msg_role: v.role,
        content: v.content.slice(0, 9900),
        cited_dial_ids: v.citedDialIds ?? [],
        created_at: v.createdAt,
      }),
    );
  },
};

import type { Store } from "../client";
import { id, q } from "../zcql";
import { T } from "../tables";

type Raw = Record<string, unknown>;
const date = (v: unknown): Date => (v ? new Date(String(v)) : new Date(0));
const newestFirst = <R extends { at: Date }>(a: R, b: R) => b.at.getTime() - a.at.getTime();
const inList = (ids: string[]) => ids.map(id).join(", ");

/** Embeddings are stored as JSON text in a 10,000-char column; vectors that don't fit are dropped. */
const EMBED_MAX = 9800;
function encodeEmbedding(v: number[] | null | undefined): number[] | null {
  if (!v) return null;
  const rounded = v.map((x) => Math.round(x * 1e4) / 1e4);
  return JSON.stringify(rounded).length <= EMBED_MAX ? rounded : null;
}

export type PassageRow = { dialId: string; ord: number; heading: string | null; text: string; charStart: number; embedding: number[] | null };

function toPassage(r: Raw): PassageRow {
  return {
    dialId: String(r.dial_id),
    ord: Number(r.ord ?? 0),
    heading: r.heading == null ? null : String(r.heading),
    text: String(r.body ?? ""),
    charStart: r.char_start == null ? -1 : Number(r.char_start),
    embedding: Array.isArray(r.embedding) ? (r.embedding as number[]) : null,
  };
}

export const passages = {
  async replace(st: Store, userKey: string, dialId: string, rows: Array<Omit<PassageRow, "dialId">>): Promise<void> {
    await st.remove(T.passages, `user_key = ${q(userKey)} AND dial_id = ${id(dialId)}`);
    await st.insertMany(
      T.passages,
      rows.map((r) => ({
        user_key: userKey, dial_id: dialId, ord: r.ord, heading: r.heading, body: r.text.slice(0, 9000) || " ",
        char_start: r.charStart, embedding: encodeEmbedding(r.embedding),
      })),
    );
  },
  async forUser(st: Store, userKey: string, dialIds?: string[]): Promise<PassageRow[]> {
    if (!dialIds) return (await st.select(T.passages, `user_key = ${q(userKey)}`)).map(toPassage);
    const out: PassageRow[] = [];
    for (let i = 0; i < dialIds.length; i += 100) {
      const c = dialIds.slice(i, i + 100);
      out.push(...(await st.select(T.passages, `user_key = ${q(userKey)} AND dial_id IN (${inList(c)})`)).map(toPassage));
    }
    return out;
  },
  /** Dial ids that have at least one passage, and those with an embedding. */
  async coverage(st: Store, userKey: string): Promise<{ indexed: Set<string>; embedded: Set<string> }> {
    const rows = await passages.forUser(st, userKey);
    return {
      indexed: new Set(rows.map((r) => r.dialId)),
      embedded: new Set(rows.filter((r) => r.embedding).map((r) => r.dialId)),
    };
  },
};

export type SelectionRow = { dialId: string; queryNorm: string; count: number; lastAt: Date };

export const selections = {
  async list(st: Store, userKey: string): Promise<SelectionRow[]> {
    const rows = await st.select(T.searchSelections, `user_key = ${q(userKey)}`);
    return rows
      .map((r) => ({ dialId: String(r.dial_id), queryNorm: String(r.query_norm), count: Number(r.hit_count ?? 1), lastAt: date(r.last_at) }))
      .sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
  },
  async record(st: Store, userKey: string, queryNorm: string, dialId: string, cap: number): Promise<void> {
    const pk = `${userKey}:${queryNorm}:${dialId}`;
    const existing = await st.first(T.searchSelections, `pk = ${q(pk)}`);
    if (existing) {
      await st.update(T.searchSelections, String(existing.id), { hit_count: Number(existing.hit_count ?? 1) + 1, last_at: new Date() });
    } else {
      try {
        await st.insert(T.searchSelections, { pk, user_key: userKey, query_norm: queryNorm, dial_id: dialId, hit_count: 1, last_at: new Date() });
      } catch {
        /* a concurrent insert won the unique pk; the count is approximate */
      }
    }
    const raw = await st.select(T.searchSelections, `user_key = ${q(userKey)}`);
    if (raw.length > cap) {
      const old = raw.sort((a, b) => date(b.last_at).getTime() - date(a.last_at).getTime()).slice(cap).map((r) => String(r.id));
      for (let i = 0; i < old.length; i += 100) await st.remove(T.searchSelections, `ROWID IN (${inList(old.slice(i, i + 100))})`);
    }
  },
};

export const pins = {
  async forQuery(st: Store, userKey: string, queryNorm: string): Promise<string[]> {
    const rows = await st.select(T.searchPins, `user_key = ${q(userKey)} AND query_norm = ${q(queryNorm)}`);
    return rows.map((r) => ({ id: String(r.dial_id), at: date(r.created_at) })).sort((a, b) => a.at.getTime() - b.at.getTime()).map((r) => r.id);
  },
  async add(st: Store, userKey: string, queryNorm: string, dialId: string): Promise<void> {
    const pk = `${userKey}:${queryNorm}:${dialId}`;
    if (await st.first(T.searchPins, `pk = ${q(pk)}`)) return;
    try {
      await st.insert(T.searchPins, { pk, user_key: userKey, query_norm: queryNorm, dial_id: dialId, created_at: new Date() });
    } catch {
      /* already pinned */
    }
  },
  async remove(st: Store, userKey: string, queryNorm: string, dialId: string): Promise<void> {
    await st.remove(T.searchPins, `pk = ${q(`${userKey}:${queryNorm}:${dialId}`)}`);
  },
};

export const history = {
  async recent(st: Store, userKey: string, limit: number): Promise<Array<{ query: string; createdAt: Date }>> {
    const rows = (await st.select(T.searchHistory, `user_key = ${q(userKey)}`)).map((r) => ({ query: String(r.query), at: date(r.created_at) })).sort(newestFirst);
    const seen = new Set<string>();
    const out: Array<{ query: string; createdAt: Date }> = [];
    for (const r of rows) {
      if (seen.has(r.query)) continue;
      seen.add(r.query);
      out.push({ query: r.query, createdAt: r.at });
      if (out.length >= limit) break;
    }
    return out;
  },
  async add(st: Store, userKey: string, query: string, cap: number): Promise<void> {
    await st.insert(T.searchHistory, { user_key: userKey, query, created_at: new Date() });
    const rows = (await st.select(T.searchHistory, `user_key = ${q(userKey)}`)).map((r) => ({ id: String(r.id), at: date(r.created_at) })).sort(newestFirst);
    const old = rows.slice(cap).map((r) => r.id);
    for (let i = 0; i < old.length; i += 100) await st.remove(T.searchHistory, `ROWID IN (${inList(old.slice(i, i + 100))})`);
  },
  async clear(st: Store, userKey: string): Promise<void> {
    await st.remove(T.searchHistory, `user_key = ${q(userKey)}`);
  },
};

export const savedSearches = {
  async list(st: Store, userKey: string, cap: number): Promise<Array<{ query: string; createdAt: Date }>> {
    return (await st.select(T.savedSearches, `user_key = ${q(userKey)}`))
      .map((r) => ({ query: String(r.query), at: date(r.created_at) }))
      .sort(newestFirst)
      .slice(0, cap)
      .map((r) => ({ query: r.query, createdAt: r.at }));
  },
  async save(st: Store, userKey: string, queryNorm: string, query: string, cap: number): Promise<void> {
    const pk = `${userKey}:${queryNorm}`;
    const existing = await st.first(T.savedSearches, `pk = ${q(pk)}`);
    if (existing) await st.update(T.savedSearches, String(existing.id), { query, created_at: new Date() });
    else await st.insert(T.savedSearches, { pk, user_key: userKey, query_norm: queryNorm, query, created_at: new Date() });
    const rows = (await st.select(T.savedSearches, `user_key = ${q(userKey)}`)).map((r) => ({ id: String(r.id), at: date(r.created_at) })).sort(newestFirst);
    const old = rows.slice(cap).map((r) => r.id);
    if (old.length) await st.remove(T.savedSearches, `ROWID IN (${inList(old)})`);
  },
  async remove(st: Store, userKey: string, queryNorm: string): Promise<void> {
    await st.remove(T.savedSearches, `pk = ${q(`${userKey}:${queryNorm}`)}`);
  },
};

export const blockedDomains = {
  async list(st: Store, userKey: string): Promise<string[]> {
    return (await st.select(T.blockedDomains, `user_key = ${q(userKey)}`))
      .map((r) => ({ d: String(r.domain), at: date(r.created_at) }))
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .map((r) => r.d);
  },
  async add(st: Store, userKey: string, domain: string): Promise<void> {
    const pk = `${userKey}:${domain}`;
    if (await st.first(T.blockedDomains, `pk = ${q(pk)}`)) return;
    await st.insert(T.blockedDomains, { pk, user_key: userKey, domain, created_at: new Date() });
  },
  async remove(st: Store, userKey: string, domain: string): Promise<void> {
    await st.remove(T.blockedDomains, `pk = ${q(`${userKey}:${domain}`)}`);
  },
};

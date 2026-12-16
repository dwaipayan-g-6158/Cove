import type { Store } from "../store";
import { id, q } from "../zcql";
import { T } from "../tables";
import { toGroup, type GroupRow } from "./workspaces";

type Raw = Record<string, unknown>;
const d = (v: unknown): Date | null => (v ? new Date(String(v)) : null);
const s = (v: unknown): string | null => (v == null || v === "" ? null : String(v));
const n = (v: unknown): number | null => (v == null || v === "" ? null : Number(v));

export type SiteBlockKind = "nav" | "side" | "hero" | "img" | "btn" | "head" | "text";
/** One part of a page's first screen. x/y/w/h are percentages of the viewport (0-100). */
export interface SiteBlock {
  k: SiteBlockKind;
  x: number;
  y: number;
  w: number;
  h: number;
  c: string | null;
}
export interface SiteLayoutData {
  v: 1;
  bg: string | null;
  blocks: SiteBlock[];
}

export type DialRow = {
  id: string;
  userId: string;
  groupId: string | null;
  url: string;
  normalizedUrl: string;
  title: string;
  titleLocked: boolean;
  description: string | null;
  notes: string | null;
  inbox: boolean;
  domain: string;
  faviconUrl: string | null;
  thumbnailUrl: string | null;
  thumbnailSource: string;
  siteColor: string | null;
  siteDark: boolean | null;
  siteLayout: unknown;
  category: string | null;
  contentType: string | null;
  tags: string[];
  pinned: boolean;
  position: number;
  visitCount: number;
  lastVisitedAt: Date | null;
  healthStatus: string;
  httpStatus: number | null;
  finalUrl: string | null;
  healthCheckedAt: Date | null;
  healthNote: string | null;
  enrichmentStatus: string;
  pageText: string | null;
  lang: string | null;
  initials: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export function toDial(r: Raw): DialRow {
  return {
    id: String(r.id),
    userId: String(r.user_key),
    groupId: s(r.group_id),
    url: String(r.url ?? ""),
    normalizedUrl: String(r.normalized_url ?? ""),
    title: String(r.title ?? ""),
    titleLocked: r.title_locked === true,
    description: s(r.description),
    notes: s(r.notes),
    inbox: r.inbox === true,
    domain: String(r.domain ?? ""),
    faviconUrl: s(r.favicon_url),
    thumbnailUrl: s(r.thumbnail_url),
    thumbnailSource: s(r.thumbnail_source) ?? "none",
    siteColor: s(r.site_color),
    siteDark: r.site_dark == null || r.site_dark === "" ? null : String(r.site_dark) === "true",
    siteLayout: r.site_layout ?? null,
    category: s(r.category),
    contentType: s(r.content_type),
    tags: Array.isArray(r.tags) ? (r.tags as string[]) : [],
    pinned: r.pinned === true,
    position: Number(r.position ?? 0),
    visitCount: Number(r.visit_count ?? 0),
    lastVisitedAt: d(r.last_visited_at),
    healthStatus: s(r.health_status) ?? "unchecked",
    httpStatus: n(r.http_status),
    finalUrl: s(r.final_url),
    healthCheckedAt: d(r.health_checked_at),
    healthNote: s(r.health_note),
    enrichmentStatus: s(r.enrichment_status) ?? "pending",
    pageText: s(r.page_text),
    lang: s(r.lang),
    initials: s(r.initials),
    createdAt: d(r.created_at) ?? new Date(0),
    updatedAt: d(r.updated_at) ?? new Date(0),
  };
}

export type DialPatch = Partial<Omit<DialRow, "id" | "userId">>;

const DIAL_COLS: Record<keyof DialPatch, string> = {
  groupId: "group_id", url: "url", normalizedUrl: "normalized_url", title: "title", titleLocked: "title_locked",
  description: "description", notes: "notes", inbox: "inbox", domain: "domain", faviconUrl: "favicon_url",
  thumbnailUrl: "thumbnail_url", thumbnailSource: "thumbnail_source", siteColor: "site_color", siteDark: "site_dark",
  siteLayout: "site_layout", category: "category", contentType: "content_type", tags: "tags", pinned: "pinned",
  position: "position", visitCount: "visit_count", lastVisitedAt: "last_visited_at", healthStatus: "health_status",
  httpStatus: "http_status", finalUrl: "final_url", healthCheckedAt: "health_checked_at", healthNote: "health_note",
  enrichmentStatus: "enrichment_status", pageText: "page_text", lang: "lang", initials: "initials",
  createdAt: "created_at", updatedAt: "updated_at",
};

export function dialCols(p: DialPatch): Raw {
  const out: Raw = {};
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined) continue;
    const col = DIAL_COLS[k as keyof DialPatch];
    if (!col) continue;
    out[col] = k === "siteDark" ? (v == null ? null : String(v)) : k === "pageText" && typeof v === "string" ? v.slice(0, 9000) : v;
  }
  return out;
}

export type CollectionRow = {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  color: string | null;
  icon: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export function toCollection(r: Raw): CollectionRow {
  return {
    id: String(r.id),
    userId: String(r.user_key),
    name: String(r.coll_name ?? ""),
    description: s(r.description),
    color: s(r.color),
    icon: s(r.icon),
    createdAt: d(r.created_at) ?? new Date(0),
    updatedAt: d(r.updated_at) ?? new Date(0),
  };
}

export type CollectionItemRow = { collectionId: string; dialId: string; addedAt: Date };

const inList = (ids: string[]) => ids.map(id).join(", ");
async function chunked<T>(ids: string[], fn: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 100) out.push(...(await fn(ids.slice(i, i + 100))));
  return out;
}

const byPosition = (a: { position: number; id: string }, b: { position: number; id: string }) =>
  a.position - b.position || (BigInt(a.id) < BigInt(b.id) ? -1 : 1);

export const groups = {
  async owned(st: Store, userKey: string, groupId: string): Promise<GroupRow | null> {
    const r = await st.first(T.groups, `ROWID = ${id(groupId)} AND user_key = ${q(userKey)}`);
    return r ? toGroup(r) : null;
  },
  async byId(st: Store, groupId: string): Promise<GroupRow | null> {
    const r = await st.first(T.groups, `ROWID = ${id(groupId)}`);
    return r ? toGroup(r) : null;
  },
  async bySlug(st: Store, slug: string): Promise<GroupRow | null> {
    const r = await st.first(T.groups, `share_slug = ${q(slug)}`);
    return r ? toGroup(r) : null;
  },
  async inWorkspace(st: Store, userKey: string, wsId: string): Promise<GroupRow[]> {
    const rows = await st.select(T.groups, `user_key = ${q(userKey)} AND workspace_id = ${id(wsId)}`);
    return rows.map(toGroup).sort(byPosition);
  },
  async names(st: Store, userKey: string, ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows = await chunked(ids, (c) => st.select(T.groups, `user_key = ${q(userKey)} AND ROWID IN (${inList(c)})`));
    return new Map(rows.map(toGroup).map((g) => [g.id, g.name]));
  },
  async locked(st: Store, userKey: string): Promise<string[]> {
    const rows = await st.select(T.groups, `user_key = ${q(userKey)} AND password_hash IS NOT NULL`);
    return rows.map(toGroup).filter((g) => g.passwordHash).map((g) => g.id);
  },
  async create(st: Store, userKey: string, v: { workspaceId: string; name: string; color?: string | null; icon?: string | null; position: number }): Promise<GroupRow> {
    const r = await st.insert(T.groups, {
      user_key: userKey,
      workspace_id: v.workspaceId,
      group_name: v.name,
      color: v.color ?? null,
      icon: v.icon ?? null,
      position: v.position,
      share_enabled: false,
      created_at: new Date(),
    });
    return toGroup(r);
  },
  async update(
    st: Store,
    groupId: string,
    p: Partial<{ name: string; color: string | null; icon: string | null; workspaceId: string; position: number; passwordHash: string | null; shareEnabled: boolean; shareSlug: string | null }>,
  ): Promise<void> {
    const cols: Raw = {};
    if (p.name !== undefined) cols.group_name = p.name;
    if (p.color !== undefined) cols.color = p.color;
    if (p.icon !== undefined) cols.icon = p.icon;
    if (p.workspaceId !== undefined) cols.workspace_id = p.workspaceId;
    if (p.position !== undefined) cols.position = p.position;
    if (p.passwordHash !== undefined) cols.password_hash = p.passwordHash;
    if (p.shareEnabled !== undefined) cols.share_enabled = p.shareEnabled;
    if (p.shareSlug !== undefined) cols.share_slug = p.shareSlug;
    if (Object.keys(cols).length) await st.update(T.groups, groupId, cols);
  },
  async maxPosition(st: Store, userKey: string, wsId: string): Promise<number> {
    const rows = await groups.inWorkspace(st, userKey, wsId);
    return rows.reduce((m, g) => Math.max(m, g.position), -1);
  },
  /** Deletes the group and (as Postgres ON DELETE CASCADE did) its dials and their collection links. */
  async removeCascade(st: Store, userKey: string, groupId: string): Promise<void> {
    const dialIds = (await st.select(T.dials, `user_key = ${q(userKey)} AND group_id = ${id(groupId)}`)).map((r) => String(r.id));
    await dials.removeMany(st, userKey, dialIds);
    await st.remove(T.groups, `ROWID = ${id(groupId)} AND user_key = ${q(userKey)}`);
  },
};

export const dials = {
  async owned(st: Store, userKey: string, dialId: string): Promise<DialRow | null> {
    const r = await st.first(T.dials, `ROWID = ${id(dialId)} AND user_key = ${q(userKey)}`);
    return r ? toDial(r) : null;
  },
  /** Background workers only (enrichment/health): the id came from an owner-checked request. */
  async byIdAny(st: Store, dialId: string): Promise<DialRow | null> {
    const r = await st.first(T.dials, `ROWID = ${id(dialId)}`);
    return r ? toDial(r) : null;
  },
  async listForUser(st: Store, userKey: string, extraWhere = ""): Promise<DialRow[]> {
    const rows = await st.select(T.dials, `user_key = ${q(userKey)}${extraWhere ? ` AND ${extraWhere}` : ""}`);
    return rows.map(toDial);
  },
  async inGroups(st: Store, userKey: string, groupIds: string[]): Promise<DialRow[]> {
    if (!groupIds.length) return [];
    return (await chunked(groupIds, (c) => st.select(T.dials, `user_key = ${q(userKey)} AND group_id IN (${inList(c)})`))).map(toDial);
  },
  async byIds(st: Store, userKey: string, ids: string[]): Promise<DialRow[]> {
    if (!ids.length) return [];
    return (await chunked(ids, (c) => st.select(T.dials, `user_key = ${q(userKey)} AND ROWID IN (${inList(c)})`))).map(toDial);
  },
  async byNormalizedUrl(st: Store, userKey: string, normalizedUrl: string): Promise<DialRow | null> {
    const r = await st.first(T.dials, `user_key = ${q(userKey)} AND normalized_url = ${q(normalizedUrl)}`);
    return r ? toDial(r) : null;
  },
  async countByGroup(st: Store, userKey: string, groupIds: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    for (const g of await dials.inGroups(st, userKey, groupIds)) if (g.groupId) out.set(g.groupId, (out.get(g.groupId) ?? 0) + 1);
    return out;
  },
  async maxPosition(st: Store, userKey: string, groupId: string | null): Promise<number> {
    const rows = await st.select(T.dials, `user_key = ${q(userKey)} AND ${groupId === null ? "group_id IS NULL" : `group_id = ${id(groupId)}`}`);
    return rows.reduce((m, r) => Math.max(m, Number(r.position ?? 0)), -1);
  },
  async create(st: Store, userKey: string, v: DialPatch & { url: string; normalizedUrl: string; title: string; domain: string }): Promise<DialRow> {
    const now = new Date();
    const r = await st.insert(T.dials, {
      user_key: userKey,
      ...dialCols({
        titleLocked: false, inbox: false, pinned: false, position: 0, visitCount: 0, tags: [],
        thumbnailSource: "none", healthStatus: "unchecked", enrichmentStatus: "pending",
        createdAt: now, updatedAt: now, ...v,
      }),
    });
    return toDial(r);
  },
  async update(st: Store, dialId: string, p: DialPatch): Promise<DialRow> {
    return toDial(await st.update(T.dials, dialId, dialCols({ updatedAt: new Date(), ...p })));
  },
  async removeMany(st: Store, userKey: string, ids: string[]): Promise<void> {
    if (!ids.length) return;
    await chunked(ids, async (c) => {
      await st.remove(T.collectionItems, `user_key = ${q(userKey)} AND dial_id IN (${inList(c)})`);
      await st.remove(T.passages, `user_key = ${q(userKey)} AND dial_id IN (${inList(c)})`);
      await st.remove(T.dials, `user_key = ${q(userKey)} AND ROWID IN (${inList(c)})`);
      return [];
    });
  },
};

export const collections = {
  async owned(st: Store, userKey: string, collId: string): Promise<CollectionRow | null> {
    const r = await st.first(T.collections, `ROWID = ${id(collId)} AND user_key = ${q(userKey)}`);
    return r ? toCollection(r) : null;
  },
  async list(st: Store, userKey: string): Promise<CollectionRow[]> {
    return (await st.select(T.collections, `user_key = ${q(userKey)}`)).map(toCollection);
  },
  async create(st: Store, userKey: string, v: { name: string; description?: string | null; color?: string | null; icon?: string | null }): Promise<CollectionRow> {
    const now = new Date();
    const r = await st.insert(T.collections, {
      user_key: userKey, coll_name: v.name, description: v.description ?? null, color: v.color ?? null, icon: v.icon ?? null,
      created_at: now, updated_at: now,
    });
    return toCollection(r);
  },
  async update(st: Store, collId: string, p: Partial<{ name: string; description: string | null; color: string | null; icon: string | null }>): Promise<void> {
    const cols: Raw = { updated_at: new Date() };
    if (p.name !== undefined) cols.coll_name = p.name;
    if (p.description !== undefined) cols.description = p.description;
    if (p.color !== undefined) cols.color = p.color;
    if (p.icon !== undefined) cols.icon = p.icon;
    await st.update(T.collections, collId, cols);
  },
  async remove(st: Store, userKey: string, collId: string): Promise<void> {
    await st.remove(T.collectionItems, `user_key = ${q(userKey)} AND collection_id = ${id(collId)}`);
    await st.remove(T.collections, `ROWID = ${id(collId)} AND user_key = ${q(userKey)}`);
  },
  async items(st: Store, userKey: string, by: { collectionIds?: string[]; dialIds?: string[] }): Promise<CollectionItemRow[]> {
    const col = by.collectionIds ? "collection_id" : "dial_id";
    const ids = by.collectionIds ?? by.dialIds ?? [];
    if (!ids.length) return [];
    const rows = await chunked(ids, (c) => st.select(T.collectionItems, `user_key = ${q(userKey)} AND ${col} IN (${inList(c)})`));
    return rows
      .map((r) => ({ collectionId: String(r.collection_id), dialId: String(r.dial_id), addedAt: d(r.added_at) ?? new Date(0) }))
      .sort((a, b) => a.addedAt.getTime() - b.addedAt.getTime());
  },
  /** Adds dials, skipping ones already present (the unique pk rejects duplicates). */
  async addItems(st: Store, userKey: string, collId: string, dialIds: string[]): Promise<void> {
    const existing = new Set((await collections.items(st, userKey, { collectionIds: [collId] })).map((i) => i.dialId));
    const now = new Date();
    const fresh = [...new Set(dialIds)].filter((x) => !existing.has(x));
    await st.insertMany(
      T.collectionItems,
      fresh.map((dialId) => ({ pk: `${collId}:${dialId}`, user_key: userKey, collection_id: collId, dial_id: dialId, added_at: now })),
    );
  },
  async removeItems(st: Store, userKey: string, collId: string, dialIds: string[]): Promise<void> {
    if (!dialIds.length) return;
    await chunked(dialIds, async (c) => {
      await st.remove(T.collectionItems, `user_key = ${q(userKey)} AND collection_id = ${id(collId)} AND dial_id IN (${inList(c)})`);
      return [];
    });
  },
};

export const activity = {
  async log(st: Store, userKey: string, kind: string, message: string, dialId?: string | null): Promise<void> {
    await st.insert(T.activity, { user_key: userKey, kind, message: message.slice(0, 9000), dial_id: dialId ?? null, created_at: new Date() });
  },
};

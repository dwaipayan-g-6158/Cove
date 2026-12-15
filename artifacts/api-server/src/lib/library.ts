import {
  activity,
  collections as collectionsRepo,
  currentStore,
  dials as dialsRepo,
  groups as groupsRepo,
  id as zid,
  type CollectionRow,
  type DialRow,
  type GroupRow,
} from "@workspace/datastore";
import { verifyUnlockToken } from "./crypto";
import { normalizeHex } from "./color";
import { cleanLayout } from "./layout";
import { activeWorkspaceId } from "./workspaces";

export type Dial = DialRow;
export type Group = GroupRow;
export type Collection = CollectionRow;

export type ActivityKind =
  | "added"
  | "visited"
  | "updated"
  | "deleted"
  | "imported"
  | "restored"
  | "health"
  | "collection"
  | "enriched";

export async function logActivity(userId: string, kind: ActivityKind, message: string, dialId?: string | null): Promise<void> {
  await activity.log(currentStore(), userId, kind, message, dialId ?? null);
}

/** Ids of password-protected groups, minus the one unlocked by a valid token. */
export async function hiddenGroupIds(userId: string, unlockToken?: string | null): Promise<string[]> {
  const locked = await groupsRepo.locked(currentStore(), userId);
  const unlocked = verifyUnlockToken(userId, unlockToken);
  return locked.filter((g) => String(g) !== String(unlocked));
}

/** ZCQL clause that hides dials in locked groups. */
export function visibleDialFilter(hidden: string[]): string {
  return hidden.length ? `(group_id IS NULL OR group_id NOT IN (${hidden.map(zid).join(", ")}))` : "ROWID IS NOT NULL";
}

/** In-memory equivalent of visibleDialFilter. */
export function isVisible(d: { groupId: string | null }, hidden: string[]): boolean {
  return d.groupId === null || !hidden.includes(d.groupId);
}

export async function ensureDefaultGroup(userId: string): Promise<Group> {
  const st = currentStore();
  const ws = await activeWorkspaceId(userId);
  const [first] = await groupsRepo.inWorkspace(st, userId, ws);
  if (first) return first;
  return groupsRepo.create(st, userId, { workspaceId: ws, name: "Home", icon: "lucide:house", position: 0 });
}

export async function nextDialPosition(userId: string, groupId: string | null): Promise<number> {
  return (await dialsRepo.maxPosition(currentStore(), userId, groupId)) + 1;
}

export async function serializeDials(rows: Dial[]) {
  if (!rows.length) return [];
  const st = currentStore();
  const userId = rows[0]!.userId;
  const groupIds = [...new Set(rows.map((r) => r.groupId).filter((g): g is string => g !== null))];
  const groupName = await groupsRepo.names(st, userId, groupIds);
  const items = await collectionsRepo.items(st, userId, { dialIds: rows.map((r) => r.id) });
  const cols = new Map<string, string[]>();
  for (const it of items) cols.set(it.dialId, [...(cols.get(it.dialId) ?? []), it.collectionId]);
  return rows.map((d) => serializeDial(d, d.groupId !== null ? (groupName.get(d.groupId) ?? null) : null, cols.get(d.id) ?? []));
}

export function serializeDial(d: Dial, groupName: string | null, collectionIds: string[]) {
  return {
    id: d.id,
    groupId: d.groupId,
    groupName,
    url: d.url,
    title: d.title,
    description: d.description,
    notes: d.notes,
    inbox: d.inbox,
    domain: d.domain,
    faviconUrl: d.faviconUrl,
    thumbnailUrl: d.thumbnailUrl,
    thumbnailSource: d.thumbnailSource as "og" | "screenshot" | "favicon" | "custom" | "upload" | "capture" | "none",
    siteColor: normalizeHex(d.siteColor),
    siteDark: d.siteDark ?? null,
    siteLayout: cleanLayout(d.siteLayout as never),
    category: d.category,
    contentType: d.contentType,
    tags: d.tags,
    pinned: d.pinned,
    position: d.position,
    visitCount: d.visitCount,
    lastVisitedAt: d.lastVisitedAt,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    healthStatus: d.healthStatus as "unchecked" | "ok" | "redirected" | "broken" | "blocked" | "unreadable" | "timeout",
    httpStatus: d.httpStatus,
    finalUrl: d.finalUrl,
    healthCheckedAt: d.healthCheckedAt,
    healthNote: d.healthNote,
    enrichmentStatus: d.enrichmentStatus as "pending" | "processing" | "done" | "failed",
    collectionIds,
  };
}

export type DialDTO = ReturnType<typeof serializeDial>;

export async function serializeGroups(rows: Group[]) {
  if (!rows.length) return [];
  const counts = await dialsRepo.countByGroup(currentStore(), rows[0]!.userId, rows.map((r) => r.id));
  return rows.map((g) => serializeGroup(g, counts.get(g.id) ?? 0));
}

export function serializeGroup(g: Group, dialCount: number) {
  return {
    id: g.id,
    workspaceId: g.workspaceId,
    name: g.name,
    color: g.color,
    icon: g.icon,
    position: g.position,
    dialCount,
    isLocked: !!g.passwordHash,
    shareEnabled: g.shareEnabled,
    shareSlug: g.shareEnabled ? g.shareSlug : null,
    createdAt: g.createdAt,
  };
}

export async function serializeCollections(rows: Collection[], hidden: string[] = []) {
  if (!rows.length) return [];
  const st = currentStore();
  const userId = rows[0]!.userId;
  const items = await collectionsRepo.items(st, userId, { collectionIds: rows.map((r) => r.id) });
  const dialMap = new Map((await dialsRepo.byIds(st, userId, [...new Set(items.map((i) => i.dialId))])).map((d) => [d.id, d]));
  const counts = new Map<string, number>();
  const thumbs = new Map<string, string[]>();
  for (const it of items) {
    const dial = dialMap.get(it.dialId);
    if (!dial || !isVisible(dial, hidden)) continue;
    counts.set(it.collectionId, (counts.get(it.collectionId) ?? 0) + 1);
    if (dial.thumbnailUrl) {
      const list = thumbs.get(it.collectionId) ?? [];
      if (list.length < 4) list.push(dial.thumbnailUrl);
      thumbs.set(it.collectionId, list);
    }
  }
  return rows.map((c) => serializeCollection(c, counts.get(c.id) ?? 0, thumbs.get(c.id) ?? []));
}

export function serializeCollection(c: Collection, dialCount: number, coverThumbnails: string[]) {
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    color: c.color,
    icon: c.icon,
    dialCount,
    coverThumbnails,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

export async function ownedCollection(userId: string, id: string): Promise<Collection | undefined> {
  return (await collectionsRepo.owned(currentStore(), userId, id)) ?? undefined;
}

export async function ownedGroup(userId: string, id: string): Promise<Group | undefined> {
  return (await groupsRepo.owned(currentStore(), userId, id)) ?? undefined;
}

/** Keep only ids of dials that belong to this user. */
export async function ownedDialIds(userId: string, ids: Array<string | number>): Promise<string[]> {
  const clean = ids.map(String).filter((x) => /^\d+$/.test(x));
  if (!clean.length) return [];
  return (await dialsRepo.byIds(currentStore(), userId, clean)).map((d) => d.id);
}

/** Parses a Data Store ROWID (digits only) from a query/path value. */
export function parseId(raw: unknown): string | null {
  const v = String(Array.isArray(raw) ? raw[0] : (raw ?? "")).trim();
  return /^\d{1,19}$/.test(v) && v !== "0" ? v : null;
}

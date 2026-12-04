import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  activityTable,
  collectionItemsTable,
  collectionsTable,
  db,
  dialsTable,
  groupsTable,
  type Collection,
  type Dial,
  type Group,
} from "@workspace/db";
import { verifyUnlockToken } from "./crypto";
import { normalizeHex } from "./color";
import { cleanLayout } from "./layout";
import { activeWorkspaceId } from "./workspaces";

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

export async function logActivity(userId: string, kind: ActivityKind, message: string, dialId?: number | null): Promise<void> {
  await db.insert(activityTable).values({ userId, kind, message, dialId: dialId ?? null });
}

/** Ids of password-protected groups, minus the one unlocked by a valid token. */
export async function hiddenGroupIds(userId: string, unlockToken?: string | null): Promise<number[]> {
  const rows = await db
    .select({ id: groupsTable.id })
    .from(groupsTable)
    .where(and(eq(groupsTable.userId, userId), isNotNull(groupsTable.passwordHash)));
  const unlocked = verifyUnlockToken(userId, unlockToken);
  return rows.map((r) => r.id).filter((id) => id !== unlocked);
}

export function visibleDialFilter(hidden: number[]) {
  return hidden.length
    ? sql`(${dialsTable.groupId} IS NULL OR ${dialsTable.groupId} NOT IN (${sql.join(
        hidden.map((h) => sql`${h}`),
        sql`, `,
      )}))`
    : sql`TRUE`;
}

export async function ensureDefaultGroup(userId: string): Promise<Group> {
  const ws = await activeWorkspaceId(userId);
  const [first] = await db
    .select()
    .from(groupsTable)
    .where(and(eq(groupsTable.userId, userId), eq(groupsTable.workspaceId, ws)))
    .orderBy(asc(groupsTable.position), asc(groupsTable.id))
    .limit(1);
  if (first) return first;
  const [created] = await db
    .insert(groupsTable)
    .values({ userId, workspaceId: ws, name: "Home", icon: "lucide:house", position: 0 })
    .returning();
  return created!;
}

export async function nextDialPosition(userId: string, groupId: number | null): Promise<number> {
  const [row] = await db
    .select({ max: sql<number>`coalesce(max(${dialsTable.position}), -1)` })
    .from(dialsTable)
    .where(
      and(eq(dialsTable.userId, userId), groupId === null ? sql`${dialsTable.groupId} IS NULL` : eq(dialsTable.groupId, groupId)),
    );
  return Number(row?.max ?? -1) + 1;
}

export async function serializeDials(rows: Dial[]) {
  if (!rows.length) return [];
  const groupIds = [...new Set(rows.map((r) => r.groupId).filter((g): g is number => g !== null))];
  const groups = groupIds.length
    ? await db.select({ id: groupsTable.id, name: groupsTable.name }).from(groupsTable).where(inArray(groupsTable.id, groupIds))
    : [];
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const items = await db
    .select({ dialId: collectionItemsTable.dialId, collectionId: collectionItemsTable.collectionId })
    .from(collectionItemsTable)
    .where(
      inArray(
        collectionItemsTable.dialId,
        rows.map((r) => r.id),
      ),
    );
  const cols = new Map<number, number[]>();
  for (const it of items) cols.set(it.dialId, [...(cols.get(it.dialId) ?? []), it.collectionId]);
  return rows.map((d) => serializeDial(d, d.groupId !== null ? (groupName.get(d.groupId) ?? null) : null, cols.get(d.id) ?? []));
}

export function serializeDial(d: Dial, groupName: string | null, collectionIds: number[]) {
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
    thumbnailSource: d.thumbnailSource as "og" | "screenshot" | "favicon" | "custom" | "upload" | "none",
    siteColor: normalizeHex(d.siteColor),
    siteDark: d.siteDark ?? null,
    siteLayout: cleanLayout(d.siteLayout),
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
  const counts = await db
    .select({ groupId: dialsTable.groupId, n: sql<number>`count(*)::int` })
    .from(dialsTable)
    .where(
      inArray(
        dialsTable.groupId,
        rows.map((r) => r.id),
      ),
    )
    .groupBy(dialsTable.groupId);
  const byId = new Map(counts.map((c) => [c.groupId, Number(c.n)]));
  return rows.map((g) => serializeGroup(g, byId.get(g.id) ?? 0));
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

export async function serializeCollections(rows: Collection[], hidden: number[] = []) {
  if (!rows.length) return [];
  const items = await db
    .select({
      collectionId: collectionItemsTable.collectionId,
      thumb: dialsTable.thumbnailUrl,
      groupId: dialsTable.groupId,
    })
    .from(collectionItemsTable)
    .innerJoin(dialsTable, eq(dialsTable.id, collectionItemsTable.dialId))
    .where(
      inArray(
        collectionItemsTable.collectionId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(collectionItemsTable.addedAt));
  const counts = new Map<number, number>();
  const thumbs = new Map<number, string[]>();
  for (const it of items) {
    if (it.groupId !== null && hidden.includes(it.groupId)) continue;
    counts.set(it.collectionId, (counts.get(it.collectionId) ?? 0) + 1);
    if (it.thumb) {
      const list = thumbs.get(it.collectionId) ?? [];
      if (list.length < 4) list.push(it.thumb);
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

export async function ownedCollection(userId: string, id: number): Promise<Collection | undefined> {
  const [c] = await db
    .select()
    .from(collectionsTable)
    .where(and(eq(collectionsTable.id, id), eq(collectionsTable.userId, userId)));
  return c;
}

export async function ownedGroup(userId: string, id: number): Promise<Group | undefined> {
  const [g] = await db
    .select()
    .from(groupsTable)
    .where(and(eq(groupsTable.id, id), eq(groupsTable.userId, userId)));
  return g;
}

/** Keep only ids of dials that belong to this user. */
export async function ownedDialIds(userId: string, ids: number[]): Promise<number[]> {
  if (!ids.length) return [];
  const rows = await db
    .select({ id: dialsTable.id })
    .from(dialsTable)
    .where(and(eq(dialsTable.userId, userId), inArray(dialsTable.id, ids)));
  return rows.map((r) => r.id);
}

export function parseId(raw: unknown): number | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  const n = Number.parseInt(String(v), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

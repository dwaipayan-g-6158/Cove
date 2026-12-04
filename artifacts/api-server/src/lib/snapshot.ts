import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  collectionItemsTable,
  collectionsTable,
  db,
  dialsTable,
  groupsTable,
  restorePointsTable,
  userSettingsTable,
  workspacesTable,
  type RestorePointRow,
} from "@workspace/db";
import { getSettingsRow } from "./settings";
import { cleanLayout } from "./layout";
import { listWorkspaceRows } from "./workspaces";
import { canonicalUrl } from "./urls";
import { normalizeHex } from "./color";
import { logger } from "./logger";

export interface SnapshotWorkspace {
  ref: number;
  name: string;
  icon: string | null;
  color: string | null;
  themeId?: string | null;
  position: number;
  backgroundLight: string | null;
  backgroundDark: string | null;
  autoStart: string | null;
  autoEnd: string | null;
  autoDays: number[];
}

export interface SnapshotGroup {
  ref: number;
  workspaceRef?: number | null;
  name: string;
  color: string | null;
  icon: string | null;
  position: number;
  passwordHash?: string | null;
  shareEnabled?: boolean;
  shareSlug?: string | null;
}

export interface SnapshotDial {
  ref: number;
  groupRef: number | null;
  url: string;
  title: string;
  titleLocked: boolean;
  description: string | null;
  notes?: string | null;
  inbox?: boolean;
  faviconUrl: string | null;
  thumbnailUrl: string | null;
  thumbnailSource: string;
  siteColor?: string | null;
  siteDark?: boolean | null;
  siteLayout?: unknown;
  category: string | null;
  contentType: string | null;
  tags: string[];
  pinned: boolean;
  position: number;
  visitCount: number;
  lastVisitedAt: string | null;
  healthStatus: string;
  httpStatus: number | null;
  finalUrl: string | null;
  healthCheckedAt: string | null;
  healthNote: string | null;
  createdAt: string;
}

export interface SnapshotCollection {
  ref: number;
  name: string;
  description: string | null;
  color: string | null;
  icon: string | null;
  dialRefs: number[];
}

export interface Snapshot {
  format: "cove";
  version: 1;
  exportedAt: string;
  settings: Record<string, unknown>;
  workspaces?: SnapshotWorkspace[];
  groups: SnapshotGroup[];
  dials: SnapshotDial[];
  collections: SnapshotCollection[];
}

export type Counts = { groups: number; dials: number; collections: number; tags: number };

export async function buildSnapshot(userId: string, opts: { forExport?: boolean } = {}): Promise<Snapshot> {
  const workspaces = await listWorkspaceRows(userId);
  const groups = await db.select().from(groupsTable).where(eq(groupsTable.userId, userId)).orderBy(asc(groupsTable.position));
  const dials = await db.select().from(dialsTable).where(eq(dialsTable.userId, userId)).orderBy(asc(dialsTable.position));
  const collections = await db.select().from(collectionsTable).where(eq(collectionsTable.userId, userId));
  const items = collections.length
    ? await db
        .select()
        .from(collectionItemsTable)
        .where(
          inArray(
            collectionItemsTable.collectionId,
            collections.map((c) => c.id),
          ),
        )
    : [];
  const settings = await getSettingsRow(userId);
  return {
    format: "cove",
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: settings.prefs ?? {},
    workspaces: workspaces.map((w) => ({
      ref: w.id,
      name: w.name,
      icon: w.icon,
      color: w.color,
      themeId: w.themeId,
      position: w.position,
      backgroundLight: w.backgroundLight,
      backgroundDark: w.backgroundDark,
      autoStart: w.autoStart,
      autoEnd: w.autoEnd,
      autoDays: w.autoDays,
    })),
    groups: groups.map((g) => ({
      ref: g.id,
      workspaceRef: g.workspaceId,
      name: g.name,
      color: g.color,
      icon: g.icon,
      position: g.position,
      ...(opts.forExport ? {} : { passwordHash: g.passwordHash, shareEnabled: g.shareEnabled, shareSlug: g.shareSlug }),
    })),
    dials: dials.map((d) => ({
      ref: d.id,
      groupRef: d.groupId,
      url: d.url,
      title: d.title,
      titleLocked: d.titleLocked,
      description: d.description,
      notes: d.notes,
      inbox: d.inbox,
      faviconUrl: d.faviconUrl,
      thumbnailUrl: d.thumbnailUrl,
      thumbnailSource: d.thumbnailSource,
      siteColor: d.siteColor,
      siteDark: d.siteDark,
      siteLayout: d.siteLayout,
      category: d.category,
      contentType: d.contentType,
      tags: d.tags,
      pinned: d.pinned,
      position: d.position,
      visitCount: d.visitCount,
      lastVisitedAt: d.lastVisitedAt?.toISOString() ?? null,
      healthStatus: d.healthStatus,
      httpStatus: d.httpStatus,
      finalUrl: d.finalUrl,
      healthCheckedAt: d.healthCheckedAt?.toISOString() ?? null,
      healthNote: d.healthNote,
      createdAt: d.createdAt.toISOString(),
    })),
    collections: collections.map((c) => ({
      ref: c.id,
      name: c.name,
      description: c.description,
      color: c.color,
      icon: c.icon,
      dialRefs: items.filter((i) => i.collectionId === c.id).map((i) => i.dialId),
    })),
  };
}

export function countSnapshot(s: Pick<Snapshot, "groups" | "dials" | "collections">): Counts {
  const tags = new Set<string>();
  for (const d of s.dials) d.tags.forEach((t) => tags.add(t));
  return { groups: s.groups.length, dials: s.dials.length, collections: s.collections.length, tags: tags.size };
}

export async function createRestorePoint(
  userId: string,
  name: string,
  kind: "manual" | "auto" | "pre_import" | "pre_restore",
  note?: string | null,
): Promise<RestorePointRow> {
  const snapshot = await buildSnapshot(userId);
  const json = JSON.stringify(snapshot);
  const [row] = await db
    .insert(restorePointsTable)
    .values({
      userId,
      name,
      note: note ?? null,
      kind,
      counts: countSnapshot(snapshot),
      sizeBytes: Buffer.byteLength(json),
      snapshot: snapshot as unknown as Record<string, unknown>,
    })
    .returning();
  return row!;
}

export function serializeRestorePoint(r: RestorePointRow) {
  return {
    id: r.id,
    name: r.name,
    note: r.note,
    kind: r.kind as "manual" | "auto" | "pre_import" | "pre_restore",
    counts: r.counts,
    sizeBytes: r.sizeBytes,
    createdAt: r.createdAt,
  };
}

export async function currentCounts(userId: string): Promise<Counts> {
  const res = await db.execute<{ groups: number; dials: number; collections: number; tags: number }>(sql`
    SELECT
      (SELECT count(*)::int FROM groups WHERE user_id = ${userId}) AS groups,
      (SELECT count(*)::int FROM dials WHERE user_id = ${userId}) AS dials,
      (SELECT count(*)::int FROM collections WHERE user_id = ${userId}) AS collections,
      (SELECT count(DISTINCT t)::int FROM dials, unnest(tags) t WHERE user_id = ${userId}) AS tags
  `);
  const r = res.rows[0]!;
  return { groups: Number(r.groups), dials: Number(r.dials), collections: Number(r.collections), tags: Number(r.tags) };
}

export async function diffAgainstCurrent(userId: string, snap: Snapshot) {
  const current = await db.select({ url: dialsTable.url }).from(dialsTable).where(eq(dialsTable.userId, userId));
  const cur = new Set(current.map((d) => canonicalUrl(d.url)));
  const snapUrls = new Set(snap.dials.map((d) => canonicalUrl(d.url)));
  let onlyInSnapshot = 0;
  for (const u of snapUrls) if (!cur.has(u)) onlyInSnapshot++;
  let onlyInCurrent = 0;
  for (const u of cur) if (!snapUrls.has(u)) onlyInCurrent++;
  return { dialsOnlyInSnapshot: onlyInSnapshot, dialsOnlyInCurrent: onlyInCurrent };
}

/** Replace the user's groups, dials, collections and preferences with a snapshot. */
export async function applySnapshot(userId: string, snap: Snapshot): Promise<number[]> {
  const pendingIds: number[] = [];
  await db.transaction(async (tx) => {
    await tx.delete(collectionsTable).where(eq(collectionsTable.userId, userId));
    await tx.delete(dialsTable).where(eq(dialsTable.userId, userId));
    await tx.delete(groupsTable).where(eq(groupsTable.userId, userId));
    await tx.delete(workspacesTable).where(eq(workspacesTable.userId, userId));

    const wsMap = new Map<number, number>();
    const wsList = snap.workspaces?.length
      ? snap.workspaces
      : [{ ref: -1, name: "Personal", icon: "lucide:house", color: null, position: 0, backgroundLight: null, backgroundDark: null, autoStart: null, autoEnd: null, autoDays: [1, 2, 3, 4, 5] }];
    for (const w of wsList) {
      const { ref, ...vals } = w;
      const [row] = await tx.insert(workspacesTable).values({ userId, ...vals, themeId: vals.themeId ?? null }).returning({ id: workspacesTable.id });
      wsMap.set(ref, row!.id);
    }
    const firstWs = wsMap.values().next().value!;

    const groupMap = new Map<number, number>();
    for (const g of snap.groups) {
      const [row] = await tx
        .insert(groupsTable)
        .values({
          userId,
          workspaceId: (g.workspaceRef != null ? wsMap.get(g.workspaceRef) : undefined) ?? firstWs,
          name: g.name,
          color: g.color,
          icon: g.icon,
          position: g.position,
          passwordHash: g.passwordHash ?? null,
          shareEnabled: g.shareEnabled ?? false,
          shareSlug: g.shareSlug ?? null,
        })
        .returning({ id: groupsTable.id });
      groupMap.set(g.ref, row!.id);
    }

    const dialMap = new Map<number, number>();
    const CHUNK = 300;
    for (let i = 0; i < snap.dials.length; i += CHUNK) {
      const chunk = snap.dials.slice(i, i + CHUNK);
      const rows = await tx
        .insert(dialsTable)
        .values(
          chunk.map((d) => ({
            userId,
            groupId: d.groupRef !== null ? (groupMap.get(d.groupRef) ?? null) : null,
            url: d.url,
            normalizedUrl: canonicalUrl(d.url),
            title: d.title,
            titleLocked: d.titleLocked,
            description: d.description,
            notes: d.notes ?? null,
            inbox: d.inbox ?? false,
            domain: (() => {
              try {
                return new URL(d.url).hostname.replace(/^www\./, "");
              } catch {
                return d.url;
              }
            })(),
            faviconUrl: d.faviconUrl,
            thumbnailUrl: d.thumbnailUrl,
            thumbnailSource: d.thumbnailSource,
            // Restore points and exports are user-supplied JSON: only a plain #rrggbb / boolean survives.
            siteColor: normalizeHex(d.siteColor),
            siteDark: typeof d.siteDark === "boolean" ? d.siteDark : null,
            siteLayout: cleanLayout(d.siteLayout),
            category: d.category,
            contentType: d.contentType,
            tags: d.tags,
            pinned: d.pinned,
            position: d.position,
            visitCount: d.visitCount,
            lastVisitedAt: d.lastVisitedAt ? new Date(d.lastVisitedAt) : null,
            healthStatus: d.healthStatus,
            httpStatus: d.httpStatus,
            finalUrl: d.finalUrl,
            healthCheckedAt: d.healthCheckedAt ? new Date(d.healthCheckedAt) : null,
            healthNote: d.healthNote,
            enrichmentStatus: d.thumbnailUrl || d.category ? "done" : "pending",
            createdAt: new Date(d.createdAt),
          })),
        )
        .returning({ id: dialsTable.id, enrichmentStatus: dialsTable.enrichmentStatus });
      rows.forEach((r, idx) => {
        dialMap.set(chunk[idx]!.ref, r.id);
        if (r.enrichmentStatus === "pending") pendingIds.push(r.id);
      });
    }

    for (const c of snap.collections) {
      const [row] = await tx
        .insert(collectionsTable)
        .values({ userId, name: c.name, description: c.description, color: c.color, icon: c.icon })
        .returning({ id: collectionsTable.id });
      const ids = c.dialRefs.map((r) => dialMap.get(r)).filter((x): x is number => x !== undefined);
      if (ids.length) await tx.insert(collectionItemsTable).values(ids.map((dialId) => ({ collectionId: row!.id, dialId })));
    }

    const oldActive = Number((snap.settings as { activeWorkspaceId?: unknown } | undefined)?.activeWorkspaceId);
    const prefs = { ...(snap.settings ?? {}), activeWorkspaceId: wsMap.get(oldActive) ?? firstWs };
    await tx
      .insert(userSettingsTable)
      .values({ userId, prefs })
      .onConflictDoUpdate({ target: userSettingsTable.userId, set: { prefs } });
  });
  return pendingIds;
}

const AUTO_INTERVAL_MS = 24 * 60 * 60 * 1000;
const AUTO_KEEP = 14;

/** Daily automatic restore point, taken before the first change of the day. */
export async function maybeAutoSnapshot(userId: string): Promise<void> {
  try {
    const settings = await getSettingsRow(userId);
    if (settings.lastAutoSnapshotAt && Date.now() - settings.lastAutoSnapshotAt.getTime() < AUTO_INTERVAL_MS) return;
    await db.update(userSettingsTable).set({ lastAutoSnapshotAt: new Date() }).where(eq(userSettingsTable.userId, userId));
    const counts = await currentCounts(userId);
    if (counts.dials === 0 && counts.groups <= 1) return;
    const label = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    await createRestorePoint(userId, `Daily snapshot, ${label}`, "auto");
    const autos = await db
      .select({ id: restorePointsTable.id })
      .from(restorePointsTable)
      .where(and(eq(restorePointsTable.userId, userId), eq(restorePointsTable.kind, "auto")))
      .orderBy(desc(restorePointsTable.createdAt))
      .offset(AUTO_KEEP);
    if (autos.length)
      await db.delete(restorePointsTable).where(
        inArray(
          restorePointsTable.id,
          autos.map((a) => a.id),
        ),
      );
  } catch (err) {
    logger.warn({ err, userId }, "Automatic restore point failed");
  }
}


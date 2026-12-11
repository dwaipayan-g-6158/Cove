import { randomUUID } from "node:crypto";
import {
  collections as collectionsRepo,
  currentStore,
  dials as dialsRepo,
  groups as groupsRepo,
  groupsBasic,
  workspaces as workspacesRepo,
  T,
  q,
  id as zid,
} from "@workspace/datastore";
import { getSettingsRow, updateSettingsRow } from "./settings";
import { cleanLayout } from "./layout";
import { listWorkspaceRows } from "./workspaces";
import { canonicalUrl } from "./urls";
import { normalizeHex } from "./color";
import { logger } from "./logger";

// Restore points: metadata in the `restore_points` table, the snapshot JSON in
// Stratus at `snapshot_key` (it can be far larger than a 10k text column).
// Refs are row ids from the account that made the snapshot (strings since the
// Data Store move; older exports carry numbers). They only link items together.

export type Ref = string | number;

export interface SnapshotWorkspace {
  ref: Ref;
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
  ref: Ref;
  workspaceRef?: Ref | null;
  name: string;
  color: string | null;
  icon: string | null;
  position: number;
  passwordHash?: string | null;
  shareEnabled?: boolean;
  shareSlug?: string | null;
}

export interface SnapshotDial {
  ref: Ref;
  groupRef: Ref | null;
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
  ref: Ref;
  name: string;
  description: string | null;
  color: string | null;
  icon: string | null;
  dialRefs: Ref[];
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
export type RestoreKind = "manual" | "auto" | "pre_import" | "pre_restore";

export type RestorePointRow = {
  id: string;
  userId: string;
  name: string;
  note: string | null;
  kind: RestoreKind;
  counts: Counts;
  sizeBytes: number;
  snapshotKey: string | null;
  createdAt: Date;
};

const EMPTY_COUNTS: Counts = { groups: 0, dials: 0, collections: 0, tags: 0 };

function toPoint(r: Record<string, unknown>): RestorePointRow {
  return {
    id: String(r.id),
    userId: String(r.user_key),
    name: String(r.rp_name ?? ""),
    note: r.note == null || r.note === "" ? null : String(r.note),
    kind: String(r.kind) as RestoreKind,
    counts: { ...EMPTY_COUNTS, ...((r.counts as Partial<Counts> | null) ?? {}) },
    sizeBytes: Number(r.size_bytes ?? 0),
    snapshotKey: r.snapshot_key ? String(r.snapshot_key) : null,
    createdAt: r.created_at ? new Date(String(r.created_at)) : new Date(0),
  };
}

const ref = (v: Ref | null | undefined) => (v == null ? null : String(v));

export async function buildSnapshot(userId: string, opts: { forExport?: boolean } = {}): Promise<Snapshot> {
  const st = currentStore();
  const workspaces = await listWorkspaceRows(userId);
  const groups = await groupsBasic.listForUser(st, userId);
  const dials = (await dialsRepo.listForUser(st, userId)).sort((a, b) => a.position - b.position);
  const collections = await collectionsRepo.list(st, userId);
  const items = await collectionsRepo.items(st, userId, { collectionIds: collections.map((c) => c.id) });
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

// ---------------------------------------------------------------- restore point storage

export async function listRestorePoints(userId: string): Promise<RestorePointRow[]> {
  const rows = (await currentStore().select(T.restorePoints, `user_key = ${q(userId)}`)).map(toPoint);
  return rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export async function ownedRestorePoint(userId: string, pointId: string): Promise<RestorePointRow | null> {
  const r = await currentStore().first(T.restorePoints, `ROWID = ${zid(pointId)} AND user_key = ${q(userId)}`);
  return r ? toPoint(r) : null;
}

export async function loadSnapshot(rp: RestorePointRow): Promise<Snapshot | null> {
  if (!rp.snapshotKey) return null;
  const buf = await currentStore().getObject(rp.snapshotKey);
  return buf ? (JSON.parse(buf.toString("utf8")) as Snapshot) : null;
}

export async function deleteRestorePoint(rp: RestorePointRow): Promise<void> {
  const st = currentStore();
  await st.remove(T.restorePoints, `ROWID = ${zid(rp.id)} AND user_key = ${q(rp.userId)}`);
  if (rp.snapshotKey) await st.deleteObject(rp.snapshotKey).catch((err) => logger.warn({ err }, "Snapshot object delete failed"));
}

export async function createRestorePoint(userId: string, name: string, kind: RestoreKind, note?: string | null): Promise<RestorePointRow> {
  const st = currentStore();
  const snapshot = await buildSnapshot(userId);
  const json = JSON.stringify(snapshot);
  const key = `restore/${userId}/${randomUUID()}.json`;
  await st.putObject(key, json, "application/json");
  const row = await st.insert(T.restorePoints, {
    user_key: userId,
    rp_name: name.slice(0, 255),
    note: note ?? null,
    kind,
    counts: countSnapshot(snapshot),
    size_bytes: Buffer.byteLength(json),
    snapshot_key: key,
    created_at: new Date(),
  });
  return toPoint({ ...row, user_key: userId });
}

export function serializeRestorePoint(r: RestorePointRow) {
  return {
    id: r.id,
    name: r.name,
    note: r.note,
    kind: r.kind,
    counts: r.counts,
    sizeBytes: r.sizeBytes,
    createdAt: r.createdAt,
  };
}

export async function currentCounts(userId: string): Promise<Counts> {
  const st = currentStore();
  const where = `user_key = ${q(userId)}`;
  const dials = await dialsRepo.listForUser(st, userId);
  const tags = new Set<string>();
  for (const d of dials) d.tags.forEach((t) => tags.add(t));
  return {
    groups: await st.count(T.groups, where),
    dials: dials.length,
    collections: await st.count(T.collections, where),
    tags: tags.size,
  };
}

export async function diffAgainstCurrent(userId: string, snap: Snapshot) {
  const current = await dialsRepo.listForUser(currentStore(), userId);
  const cur = new Set(current.map((d) => canonicalUrl(d.url)));
  const snapUrls = new Set(snap.dials.map((d) => canonicalUrl(d.url)));
  let onlyInSnapshot = 0;
  for (const u of snapUrls) if (!cur.has(u)) onlyInSnapshot++;
  let onlyInCurrent = 0;
  for (const u of cur) if (!snapUrls.has(u)) onlyInCurrent++;
  return { dialsOnlyInSnapshot: onlyInSnapshot, dialsOnlyInCurrent: onlyInCurrent };
}

function domainFor(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * Replace the user's workspaces, groups, dials, collections and preferences with a snapshot.
 * Data Store has no transactions: the caller takes a pre_restore point first, so a failure
 * partway can be undone by restoring that point.
 */
export async function applySnapshot(userId: string, snap: Snapshot): Promise<string[]> {
  const st = currentStore();
  const pendingIds: string[] = [];

  // Clear current library (children first; Data Store has no cascades).
  for (const c of await collectionsRepo.list(st, userId)) await collectionsRepo.remove(st, userId, c.id);
  const oldDials = (await dialsRepo.listForUser(st, userId)).map((d) => d.id);
  await dialsRepo.removeMany(st, userId, oldDials);
  await st.remove(T.groups, `user_key = ${q(userId)}`);
  await st.remove(T.workspaces, `user_key = ${q(userId)}`);

  const wsMap = new Map<string, string>();
  const wsList: SnapshotWorkspace[] = snap.workspaces?.length
    ? snap.workspaces
    : [{ ref: -1, name: "Personal", icon: "lucide:house", color: null, position: 0, backgroundLight: null, backgroundDark: null, autoStart: null, autoEnd: null, autoDays: [1, 2, 3, 4, 5] }];
  for (const w of wsList) {
    const { ref: r, ...vals } = w;
    const row = await workspacesRepo.create(st, userId, { ...vals, themeId: vals.themeId ?? null });
    wsMap.set(String(r), row.id);
  }
  const firstWs = wsMap.values().next().value!;

  const groupMap = new Map<string, string>();
  for (const g of snap.groups) {
    const row = await groupsRepo.create(st, userId, {
      workspaceId: (g.workspaceRef != null ? wsMap.get(String(g.workspaceRef)) : undefined) ?? firstWs,
      name: g.name,
      color: g.color,
      icon: g.icon,
      position: g.position,
    });
    if (g.passwordHash || g.shareEnabled || g.shareSlug)
      await groupsRepo.update(st, row.id, { passwordHash: g.passwordHash ?? null, shareEnabled: g.shareEnabled ?? false, shareSlug: g.shareSlug ?? null });
    groupMap.set(String(g.ref), row.id);
  }

  const dialMap = new Map<string, string>();
  for (const d of snap.dials) {
    const enrichmentStatus = d.thumbnailUrl || d.category ? "done" : "pending";
    const row = await dialsRepo.create(st, userId, {
      groupId: d.groupRef != null ? (groupMap.get(String(d.groupRef)) ?? null) : null,
      url: d.url,
      normalizedUrl: canonicalUrl(d.url),
      title: d.title,
      titleLocked: d.titleLocked,
      description: d.description,
      notes: d.notes ?? null,
      inbox: d.inbox ?? false,
      domain: domainFor(d.url),
      faviconUrl: d.faviconUrl,
      thumbnailUrl: d.thumbnailUrl,
      thumbnailSource: d.thumbnailSource,
      // Restore points and exports are user-supplied JSON: only a plain #rrggbb / boolean survives.
      siteColor: normalizeHex(d.siteColor),
      siteDark: typeof d.siteDark === "boolean" ? d.siteDark : null,
      siteLayout: cleanLayout(d.siteLayout),
      category: d.category,
      contentType: d.contentType,
      tags: Array.isArray(d.tags) ? d.tags : [],
      pinned: d.pinned,
      position: d.position,
      visitCount: d.visitCount,
      lastVisitedAt: d.lastVisitedAt ? new Date(d.lastVisitedAt) : null,
      healthStatus: d.healthStatus,
      httpStatus: d.httpStatus,
      finalUrl: d.finalUrl,
      healthCheckedAt: d.healthCheckedAt ? new Date(d.healthCheckedAt) : null,
      healthNote: d.healthNote,
      enrichmentStatus,
      createdAt: new Date(d.createdAt),
    });
    dialMap.set(String(d.ref), row.id);
    if (enrichmentStatus === "pending") pendingIds.push(row.id);
  }

  for (const c of snap.collections) {
    const row = await collectionsRepo.create(st, userId, { name: c.name, description: c.description, color: c.color, icon: c.icon });
    const ids = c.dialRefs.map((r) => dialMap.get(String(r))).filter((x): x is string => x !== undefined);
    await collectionsRepo.addItems(st, userId, row.id, ids);
  }

  const oldActive = ref((snap.settings as { activeWorkspaceId?: Ref } | undefined)?.activeWorkspaceId);
  const prefs = { ...(snap.settings ?? {}), activeWorkspaceId: (oldActive && wsMap.get(oldActive)) || firstWs };
  await updateSettingsRow(await getSettingsRow(userId), { prefs });
  return pendingIds;
}

const AUTO_INTERVAL_MS = 24 * 60 * 60 * 1000;
const AUTO_KEEP = 14;

/** Daily automatic restore point, taken before the first change of the day. */
export async function maybeAutoSnapshot(userId: string): Promise<void> {
  try {
    const settings = await getSettingsRow(userId);
    if (settings.lastAutoSnapshotAt && Date.now() - settings.lastAutoSnapshotAt.getTime() < AUTO_INTERVAL_MS) return;
    await updateSettingsRow(settings, { lastAutoSnapshotAt: new Date() });
    const counts = await currentCounts(userId);
    if (counts.dials === 0 && counts.groups <= 1) return;
    const label = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    await createRestorePoint(userId, `Daily snapshot, ${label}`, "auto");
    const autos = (await listRestorePoints(userId)).filter((p) => p.kind === "auto").slice(AUTO_KEEP);
    for (const p of autos) await deleteRestorePoint(p);
  } catch (err) {
    logger.warn({ err, userId }, "Automatic restore point failed");
  }
}

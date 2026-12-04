import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, groupsTable, userSettingsTable, workspacesTable, type Workspace } from "@workspace/db";
import { getSettingsRow } from "./settings";

// Every user has at least one workspace. Groups created before workspaces
// existed (workspace_id NULL) are adopted by the first workspace.

export async function listWorkspaceRows(userId: string): Promise<Workspace[]> {
  let rows = await db
    .select()
    .from(workspacesTable)
    .where(eq(workspacesTable.userId, userId))
    .orderBy(asc(workspacesTable.position), asc(workspacesTable.id));
  if (!rows.length) {
    await db.insert(workspacesTable).values({ userId, name: "Personal", icon: "lucide:house", position: 0 });
    rows = await db
      .select()
      .from(workspacesTable)
      .where(eq(workspacesTable.userId, userId))
      .orderBy(asc(workspacesTable.position), asc(workspacesTable.id));
  }
  await db
    .update(groupsTable)
    .set({ workspaceId: rows[0]!.id })
    .where(and(eq(groupsTable.userId, userId), isNull(groupsTable.workspaceId)));
  return rows;
}

export async function activeWorkspaceId(userId: string, rows?: Workspace[]): Promise<number> {
  const list = rows ?? (await listWorkspaceRows(userId));
  const settings = await getSettingsRow(userId);
  const want = Number((settings.prefs as { activeWorkspaceId?: unknown } | null)?.activeWorkspaceId);
  return list.find((w) => w.id === want)?.id ?? list[0]!.id;
}

export async function setActiveWorkspace(userId: string, id: number): Promise<void> {
  const row = await getSettingsRow(userId);
  await db
    .update(userSettingsTable)
    .set({ prefs: { ...(row.prefs ?? {}), activeWorkspaceId: id } })
    .where(eq(userSettingsTable.userId, userId));
}

export async function ownedWorkspace(userId: string, id: number): Promise<Workspace | undefined> {
  const [w] = await db
    .select()
    .from(workspacesTable)
    .where(and(eq(workspacesTable.id, id), eq(workspacesTable.userId, userId)));
  return w;
}

export function serializeWorkspace(w: Workspace, groupCount: number) {
  return {
    id: w.id,
    name: w.name,
    icon: w.icon,
    color: w.color,
    themeId: w.themeId ?? null,
    position: w.position,
    backgroundLight: w.backgroundLight,
    backgroundDark: w.backgroundDark,
    autoStart: w.autoStart,
    autoEnd: w.autoEnd,
    autoDays: w.autoDays,
    groupCount,
    createdAt: w.createdAt,
  };
}

export async function workspaceList(userId: string) {
  const rows = await listWorkspaceRows(userId);
  const counts = await db
    .select({ id: groupsTable.workspaceId, n: sql<number>`count(*)::int` })
    .from(groupsTable)
    .where(
      inArray(
        groupsTable.workspaceId,
        rows.map((r) => r.id),
      ),
    )
    .groupBy(groupsTable.workspaceId);
  const byId = new Map(counts.map((c) => [c.id, Number(c.n)]));
  return {
    items: rows.map((w) => serializeWorkspace(w, byId.get(w.id) ?? 0)),
    activeId: await activeWorkspaceId(userId, rows),
  };
}

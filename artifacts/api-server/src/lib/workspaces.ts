import { currentStore, groupsBasic, workspaces, type Workspace } from "@workspace/datastore";
import { getSettingsRow, updateSettingsRow } from "./settings";

export type { Workspace };

// Every user has at least one workspace. Groups without a workspace are adopted by the first one.
// Ids are Data Store ROWIDs, sent to clients as strings.

export async function listWorkspaceRows(userId: string): Promise<Workspace[]> {
  const st = currentStore();
  let rows = await workspaces.list(st, userId);
  if (!rows.length) {
    await workspaces.create(st, userId, { name: "Personal", icon: "lucide:house", position: 0 });
    rows = await workspaces.list(st, userId);
  }
  const orphans = (await groupsBasic.listForUser(st, userId)).filter((g) => !g.workspaceId);
  for (const g of orphans) await groupsBasic.update(st, g.id, { workspaceId: rows[0]!.id });
  return rows;
}

export async function activeWorkspaceId(userId: string, rows?: Workspace[]): Promise<string> {
  const list = rows ?? (await listWorkspaceRows(userId));
  const settings = await getSettingsRow(userId);
  const want = String((settings.prefs as { activeWorkspaceId?: unknown } | null)?.activeWorkspaceId ?? "");
  return list.find((w) => w.id === want)?.id ?? list[0]!.id;
}

export async function setActiveWorkspace(userId: string, id: string): Promise<void> {
  const row = await getSettingsRow(userId);
  await updateSettingsRow(row, { prefs: { ...(row.prefs ?? {}), activeWorkspaceId: id } });
}

export async function ownedWorkspace(userId: string, id: string): Promise<Workspace | undefined> {
  return (await workspaces.owned(currentStore(), userId, id)) ?? undefined;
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
  const counts = new Map<string, number>();
  for (const g of await groupsBasic.listForUser(currentStore(), userId)) {
    if (g.workspaceId) counts.set(g.workspaceId, (counts.get(g.workspaceId) ?? 0) + 1);
  }
  return {
    items: rows.map((w) => serializeWorkspace(w, counts.get(w.id) ?? 0)),
    activeId: await activeWorkspaceId(userId, rows),
  };
}

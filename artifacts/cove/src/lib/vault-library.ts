import type { Dial, Group, Workspace } from "@workspace/api-client-react";

export interface GroupSection { group: Group; dials: Dial[] }
export interface WorkspaceSection { workspace: Workspace; groups: GroupSection[] }
export interface ArrangedLibrary {
  /** Workspaces by position, each with its groups by position. */
  sections: WorkspaceSection[];
  /** Dials with inbox true or no group, newest first (as on the Inbox page). */
  inbox: Dial[];
  /** What belongs nowhere: groups with no or an unknown workspace, and dials whose group is missing. */
  other: { groups: GroupSection[]; dials: Dial[] };
  /** Dials visible after the filter. */
  matchCount: number;
}

const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position;

/**
 * Lays a person's library out the way they see it: workspace → group → dial, then Inbox, then Other.
 * With a filter (title, URL, domain, group name or tag), groups left empty, and workspaces left with no groups, are hidden;
 * without one the structure is kept whole, empty groups included.
 */
export function arrangeLibrary(lib: { workspaces: Workspace[]; groups: Group[]; dials: Dial[] }, filter = ""): ArrangedLibrary {
  const needle = filter.trim().toLowerCase();
  const filtering = needle !== "";
  const groupById = new Map(lib.groups.map((g) => [g.id, g]));
  const hit = (d: Dial) => {
    if (!filtering) return true;
    const groupName = (d.groupId !== null ? groupById.get(d.groupId)?.name : undefined) ?? d.groupName ?? "";
    return [d.title, d.url, d.domain, groupName, ...d.tags].some((s) => s.toLowerCase().includes(needle));
  };

  const inbox: Dial[] = [];
  const orphans: Dial[] = [];
  const inGroup = new Map<string, Dial[]>();
  let matchCount = 0;
  for (const d of [...lib.dials].sort(byPosition)) {
    if (!hit(d)) continue;
    matchCount++;
    if (d.inbox || d.groupId === null) inbox.push(d);
    else if (!groupById.has(d.groupId)) orphans.push(d);
    else inGroup.set(d.groupId, [...(inGroup.get(d.groupId) ?? []), d]);
  }
  inbox.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const groups = [...lib.groups].sort(byPosition);
  const section = (g: Group): GroupSection => ({ group: g, dials: inGroup.get(g.id) ?? [] });
  const keep = (s: GroupSection) => !filtering || s.dials.length > 0;
  const workspaceIds = new Set(lib.workspaces.map((w) => w.id));

  return {
    sections: [...lib.workspaces]
      .sort(byPosition)
      .map((workspace) => ({ workspace, groups: groups.filter((g) => g.workspaceId === workspace.id).map(section).filter(keep) }))
      .filter((s) => !filtering || s.groups.length > 0),
    inbox,
    other: { groups: groups.filter((g) => !g.workspaceId || !workspaceIds.has(g.workspaceId)).map(section).filter(keep), dials: orphans },
    matchCount,
  };
}

/** The letters on a person's avatar: first letters of the first two words of their name, else of their email's local part. */
export function initialsOf(name: string | null, email: string): string {
  const words = (name?.trim() ? name.trim().split(/\s+/) : (email.split("@")[0] ?? "").split(/[._-]+/)).filter(Boolean);
  const letters = words.slice(0, 2).map((w) => Array.from(w)[0]).join("");
  return letters ? letters.toUpperCase() : "?";
}

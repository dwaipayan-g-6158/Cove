import type { Store } from "../client";
import { id, q } from "../zcql";
import { T } from "../tables";

export type Workspace = {
  id: string;
  userId: string;
  name: string;
  icon: string | null;
  color: string | null;
  themeId: string | null;
  position: number;
  backgroundLight: string | null;
  backgroundDark: string | null;
  autoStart: string | null;
  autoEnd: string | null;
  autoDays: number[];
  createdAt: Date;
};

export type GroupRow = {
  id: string;
  userId: string;
  workspaceId: string | null;
  name: string;
  color: string | null;
  icon: string | null;
  position: number;
  passwordHash: string | null;
  shareEnabled: boolean;
  shareSlug: string | null;
  createdAt: Date;
};

type Raw = Record<string, unknown>;
const d = (v: unknown): Date | null => (v ? new Date(String(v)) : null);
const s = (v: unknown): string | null => (v == null || v === "" ? null : String(v));

function toWorkspace(r: Raw): Workspace {
  return {
    id: String(r.id),
    userId: String(r.user_key),
    name: String(r.ws_name ?? ""),
    icon: s(r.icon),
    color: s(r.color),
    themeId: s(r.theme_id),
    position: Number(r.position ?? 0),
    backgroundLight: s(r.background_light),
    backgroundDark: s(r.background_dark),
    autoStart: s(r.auto_start),
    autoEnd: s(r.auto_end),
    autoDays: Array.isArray(r.auto_days) ? (r.auto_days as number[]) : [1, 2, 3, 4, 5],
    createdAt: d(r.created_at) ?? new Date(0),
  };
}

export function toGroup(r: Raw): GroupRow {
  return {
    id: String(r.id),
    userId: String(r.user_key),
    workspaceId: s(r.workspace_id),
    name: String(r.group_name ?? ""),
    color: s(r.color),
    icon: s(r.icon),
    position: Number(r.position ?? 0),
    passwordHash: s(r.password_hash),
    shareEnabled: r.share_enabled === true,
    shareSlug: s(r.share_slug),
    createdAt: d(r.created_at) ?? new Date(0),
  };
}

type WsPatch = Partial<Omit<Workspace, "id" | "userId" | "createdAt">>;

function wsCols(p: WsPatch): Raw {
  return {
    ws_name: p.name,
    icon: p.icon,
    color: p.color,
    theme_id: p.themeId,
    position: p.position,
    background_light: p.backgroundLight,
    background_dark: p.backgroundDark,
    auto_start: p.autoStart,
    auto_end: p.autoEnd,
    auto_days: p.autoDays,
  };
}

const byPosition = (a: { position: number; id: string }, b: { position: number; id: string }) =>
  a.position - b.position || (BigInt(a.id) < BigInt(b.id) ? -1 : 1);

export const workspaces = {
  async list(st: Store, userKey: string): Promise<Workspace[]> {
    const rows = await st.select(T.workspaces, `user_key = ${q(userKey)}`);
    return rows.map(toWorkspace).sort(byPosition);
  },
  async owned(st: Store, userKey: string, wsId: string): Promise<Workspace | null> {
    const r = await st.first(T.workspaces, `ROWID = ${id(wsId)} AND user_key = ${q(userKey)}`);
    return r ? toWorkspace(r) : null;
  },
  async create(st: Store, userKey: string, p: WsPatch & { name: string }): Promise<Workspace> {
    const r = await st.insert(T.workspaces, {
      user_key: userKey,
      ...wsCols({ position: 0, autoDays: [1, 2, 3, 4, 5], ...p }),
      created_at: new Date(),
    });
    return toWorkspace(r);
  },
  async update(st: Store, wsId: string, p: WsPatch): Promise<void> {
    await st.update(T.workspaces, wsId, wsCols(p));
  },
  async remove(st: Store, userKey: string, wsId: string): Promise<void> {
    await st.remove(T.workspaces, `ROWID = ${id(wsId)} AND user_key = ${q(userKey)}`);
  },
};

/** The group operations workspaces need; the full groups repo builds on these. */
export const groupsBasic = {
  async listForUser(st: Store, userKey: string): Promise<GroupRow[]> {
    const rows = await st.select(T.groups, `user_key = ${q(userKey)}`);
    return rows.map(toGroup).sort(byPosition);
  },
  async create(st: Store, userKey: string, v: { workspaceId: string; name: string; icon?: string | null; position: number }): Promise<GroupRow> {
    const r = await st.insert(T.groups, {
      user_key: userKey,
      workspace_id: v.workspaceId,
      group_name: v.name,
      icon: v.icon ?? null,
      position: v.position,
      share_enabled: false,
      created_at: new Date(),
    });
    return toGroup(r);
  },
  async update(st: Store, groupId: string, p: { workspaceId?: string; position?: number }): Promise<void> {
    await st.update(T.groups, groupId, { workspace_id: p.workspaceId, position: p.position });
  },
  async remove(st: Store, userKey: string, groupIds: string[]): Promise<void> {
    for (let i = 0; i < groupIds.length; i += 100) {
      const chunk = groupIds.slice(i, i + 100).map(id).join(", ");
      await st.remove(T.groups, `user_key = ${q(userKey)} AND ROWID IN (${chunk})`);
    }
  },
  /** Group ids (of the given ones) that still hold at least one link. */
  async withDials(st: Store, userKey: string, groupIds: string[]): Promise<Set<string>> {
    const out = new Set<string>();
    for (const g of groupIds) {
      if ((await st.count(T.dials, `user_key = ${q(userKey)} AND group_id = ${id(g)}`)) > 0) out.add(g);
    }
    return out;
  },
};

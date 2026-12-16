import { Router, type IRouter, type Request } from "express";
import {
  collections as collectionsRepo,
  currentStore,
  dials as dialsRepo,
  groupsBasic,
  users as usersRepo,
  workspaces as workspacesRepo,
  T,
  type User,
} from "@workspace/datastore";
import { serializeCollections, serializeDials, serializeGroups } from "../lib/library";
import { serializeWorkspace } from "../lib/workspaces";
import { isActivated, requireSuperadmin } from "../middlewares/auth";

// Hidden superadmin area. Non-superadmins always get a plain 404.
// View-only, and every request is written to the audit log.
// These are the only cross-user reads in the app (no user_key filter), by design.
const router: IRouter = Router();
router.use("/vault", requireSuperadmin);

const ALL = "ROWID IS NOT NULL";

async function audit(req: Request, action: string, target?: User | null, detail?: string) {
  await currentStore().insert(T.adminAudit, {
    actor_id: req.coveUser!.id,
    actor_email: req.coveUser!.email,
    action,
    target_user_id: target?.id ?? null,
    target_email: target?.email ?? null,
    detail: detail ?? null,
    created_at: new Date(),
  });
}

function tally(rows: Array<Record<string, unknown>>): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = String(r.user_key);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

async function vaultUsers(limit?: number) {
  const st = currentStore();
  const rows = (await st.select(T.users, ALL)).map((r) => ({
    id: String(r.user_key),
    email: String(r.email ?? ""),
    name: r.display_name ? String(r.display_name) : null,
    emailVerified: r.email_verified === true,
    activatedAt: r.activated_at ? new Date(String(r.activated_at)) : null,
    createdAt: r.created_at ? new Date(String(r.created_at)) : new Date(0),
    lastSeenAt: r.last_seen_at ? new Date(String(r.last_seen_at)) : null,
  }));
  rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const list = limit ? rows.slice(0, limit) : rows;
  const dials = tally(await st.select(T.dials, ALL));
  const groups = tally(await st.select(T.groups, ALL));
  const colls = tally(await st.select(T.collections, ALL));
  return list.map((u) => ({
    id: u.id,
    email: u.email,
    name: u.name,
    activated: isActivated({ id: u.id, email: u.email, emailVerified: u.emailVerified, activatedAt: u.activatedAt } as User),
    dialCount: dials.get(u.id) ?? 0,
    groupCount: groups.get(u.id) ?? 0,
    collectionCount: colls.get(u.id) ?? 0,
    createdAt: u.createdAt,
    lastSeenAt: u.lastSeenAt,
  }));
}

router.get("/vault/overview", async (req, res) => {
  await audit(req, "view_overview");
  const st = currentStore();
  const weekAgo = Date.now() - 7 * 86_400_000;
  const users = await st.select(T.users, ALL);
  const active = users.filter((u) => u.last_seen_at && new Date(String(u.last_seen_at)).getTime() >= weekAgo).length;
  res.json({
    totalUsers: users.length,
    activeUsers: active,
    totalDials: await st.count(T.dials, ALL),
    totalGroups: await st.count(T.groups, ALL),
    recentUsers: await vaultUsers(8),
  });
});

router.get("/vault/users", async (req, res) => {
  await audit(req, "list_users");
  res.json(await vaultUsers());
});

router.get("/vault/users/:id", async (req, res) => {
  const st = currentStore();
  const targetId = String(req.params.id ?? "");
  const target = await usersRepo.byId(st, targetId);
  if (!target) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  // These reads don't depend on each other, so they run side by side. Nothing is sent until the audit row is written.
  // workspacesRepo.list is a plain read: listWorkspaceRows would create a "Personal" workspace and re-parent groups, which a view-only route must not do.
  const [, groups, dialRows, collections, workspaceRows] = await Promise.all([
    audit(req, "view_library", target),
    groupsBasic.listForUser(st, targetId),
    dialsRepo.listForUser(st, targetId),
    collectionsRepo.list(st, targetId),
    workspacesRepo.list(st, targetId),
  ]);
  const dials = dialRows.sort((a, b) => String(a.groupId ?? "").localeCompare(String(b.groupId ?? "")) || a.position - b.position);
  const groupsPerWorkspace = new Map<string, number>();
  for (const g of groups) if (g.workspaceId) groupsPerWorkspace.set(g.workspaceId, (groupsPerWorkspace.get(g.workspaceId) ?? 0) + 1);
  const [serializedGroups, serializedDials, serializedCollections] = await Promise.all([
    serializeGroups(groups),
    serializeDials(dials),
    serializeCollections(collections),
  ]);
  res.json({
    // Same shape as a row of GET /vault/users, counted from the rows just read (no scan of every user's data).
    user: {
      id: target.id,
      email: target.email,
      name: target.name,
      activated: isActivated(target),
      dialCount: dials.length,
      groupCount: groups.length,
      collectionCount: collections.length,
      createdAt: target.createdAt,
      lastSeenAt: target.lastSeenAt,
    },
    workspaces: workspaceRows.map((w) => serializeWorkspace(w, groupsPerWorkspace.get(w.id) ?? 0)),
    groups: serializedGroups,
    dials: serializedDials,
    collections: serializedCollections,
  });
});

// Every user's bookmarks in one list. Read-only; the view itself is audit-logged.
router.get("/vault/bookmarks", async (req, res) => {
  const st = currentStore();
  const [dialRows, groupRows, userRows] = await Promise.all([
    st.select(T.dials, ALL),
    st.select(T.groups, ALL),
    st.select(T.users, ALL),
  ]);
  await audit(req, "view_all_bookmarks", null, `${dialRows.length} bookmarks`);
  const groupNames = new Map(groupRows.map((g) => [String(g.id), String(g.group_name ?? "")]));
  const owners = new Map(
    userRows.map((u) => [String(u.user_key), { email: String(u.email ?? ""), name: u.display_name ? String(u.display_name) : null }]),
  );
  const out = dialRows.map((r) => {
    const ownerId = String(r.user_key);
    const owner = owners.get(ownerId);
    return {
      id: String(r.id),
      url: String(r.url ?? ""),
      title: String(r.title ?? ""),
      domain: String(r.domain ?? ""),
      faviconUrl: r.favicon_url ? String(r.favicon_url) : null,
      groupName: r.group_id ? (groupNames.get(String(r.group_id)) ?? null) : null,
      ownerId,
      ownerEmail: owner?.email ?? "",
      ownerName: owner?.name ?? null,
      createdAt: r.created_at ? new Date(String(r.created_at)) : new Date(0),
    };
  });
  out.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  res.json(out);
});

router.get("/vault/audit", async (req, res) => {
  await audit(req, "view_audit");
  const rows = (await currentStore().select(T.adminAudit, ALL, "ROWID DESC")).slice(0, 300);
  res.json(
    rows.map((r) => ({
      id: String(r.id),
      actorEmail: String(r.actor_email ?? ""),
      action: String(r.action ?? ""),
      targetEmail: r.target_email ? String(r.target_email) : null,
      detail: r.detail ? String(r.detail) : null,
      createdAt: r.created_at ? new Date(String(r.created_at)) : new Date(0),
    })),
  );
});

export default router;

import { Router, type IRouter, type Request } from "express";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { adminAuditTable, collectionsTable, db, dialsTable, groupsTable, invitesTable, usersTable, type User } from "@workspace/db";
import { serializeCollections, serializeDials, serializeGroups } from "../lib/library";
import { isActivated, requireSuperadmin } from "../middlewares/auth";

// Hidden superadmin area. Non-superadmins always get a plain 404.
// View-only, and every request is written to the audit log.
const router: IRouter = Router();
router.use("/vault", requireSuperadmin);

async function audit(req: Request, action: string, target?: User | null, detail?: string) {
  await db.insert(adminAuditTable).values({
    actorId: req.coveUser!.id,
    actorEmail: req.coveUser!.email,
    action,
    targetUserId: target?.id ?? null,
    targetEmail: target?.email ?? null,
    detail: detail ?? null,
  });
}

async function vaultUsers(limit?: number) {
  const rows = await db.execute<{
    id: string;
    email: string;
    name: string | null;
    activated_at: Date | null;
    email_verified: boolean;
    created_at: Date;
    last_seen_at: Date | null;
    dials: number;
    groups: number;
    collections: number;
  }>(sql`
    SELECT u.id, u.email, u.name, u.activated_at, u.email_verified, u.created_at, u.last_seen_at,
      (SELECT count(*)::int FROM dials d WHERE d.user_id = u.id) AS dials,
      (SELECT count(*)::int FROM groups g WHERE g.user_id = u.id) AS groups,
      (SELECT count(*)::int FROM collections c WHERE c.user_id = u.id) AS collections
    FROM users u
    ORDER BY u.created_at DESC
    ${limit ? sql`LIMIT ${limit}` : sql``}
  `);
  return rows.rows.map((r) => ({
    id: r.id,
    email: r.email,
    name: r.name,
    activated: isActivated({
      id: r.id,
      email: r.email,
      emailVerified: r.email_verified,
      activatedAt: r.activated_at,
    } as User),
    dialCount: Number(r.dials),
    groupCount: Number(r.groups),
    collectionCount: Number(r.collections),
    createdAt: new Date(r.created_at),
    lastSeenAt: r.last_seen_at ? new Date(r.last_seen_at) : null,
  }));
}

router.get("/vault/overview", async (req, res) => {
  await audit(req, "view_overview");
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  const [totals] = (
    await db.execute<{ users: number; active: number; dials: number; groups: number }>(sql`
      SELECT
        (SELECT count(*)::int FROM users) AS users,
        (SELECT count(*)::int FROM users WHERE last_seen_at >= ${weekAgo}) AS active,
        (SELECT count(*)::int FROM dials) AS dials,
        (SELECT count(*)::int FROM groups) AS groups
    `)
  ).rows;
  const [{ pending } = { pending: 0 }] = await db
    .select({ pending: sql<number>`count(*)::int` })
    .from(invitesTable)
    .where(and(isNull(invitesTable.usedAt), isNull(invitesTable.revokedAt), sql`(${invitesTable.expiresAt} IS NULL OR ${invitesTable.expiresAt} > now())`));
  res.json({
    totalUsers: Number(totals?.users ?? 0),
    activeUsers: Number(totals?.active ?? 0),
    totalDials: Number(totals?.dials ?? 0),
    totalGroups: Number(totals?.groups ?? 0),
    pendingInvites: Number(pending),
    recentUsers: await vaultUsers(8),
  });
});

router.get("/vault/users", async (req, res) => {
  await audit(req, "list_users");
  res.json(await vaultUsers());
});

router.get("/vault/users/:id", async (req, res) => {
  const targetId = String(req.params.id ?? "");
  const [target] = await db.select().from(usersTable).where(eq(usersTable.id, targetId));
  if (!target) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  await audit(req, "view_library", target);
  const groups = await db.select().from(groupsTable).where(eq(groupsTable.userId, targetId)).orderBy(asc(groupsTable.position));
  const dials = await db
    .select()
    .from(dialsTable)
    .where(eq(dialsTable.userId, targetId))
    .orderBy(asc(dialsTable.groupId), asc(dialsTable.position));
  const collections = await db.select().from(collectionsTable).where(eq(collectionsTable.userId, targetId));
  const [summary] = (await vaultUsers()).filter((u) => u.id === targetId);
  res.json({
    user: summary,
    groups: await serializeGroups(groups),
    dials: await serializeDials(dials),
    collections: await serializeCollections(collections),
  });
});

router.get("/vault/audit", async (req, res) => {
  await audit(req, "view_audit");
  const rows = await db.select().from(adminAuditTable).orderBy(desc(adminAuditTable.createdAt)).limit(300);
  res.json(
    rows.map((r) => ({
      id: r.id,
      actorEmail: r.actorEmail,
      action: r.action,
      targetEmail: r.targetEmail,
      detail: r.detail,
      createdAt: r.createdAt,
    })),
  );
});

export default router;

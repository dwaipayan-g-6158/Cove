import { Router, type IRouter } from "express";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, dialsTable, groupsTable } from "@workspace/db";
import {
  CreateGroupBody,
  ListGroupsQueryParams,
  ReorderGroupsBody,
  SetGroupPasswordBody,
  SetGroupSharingBody,
  UnlockGroupBody,
  UpdateGroupBody,
} from "@workspace/api-zod";
import { hashPassword, randomString, signUnlockToken, verifyPassword } from "../lib/crypto";
import { idParam, notFound, validate } from "../lib/http";
import { logActivity, ownedGroup, serializeGroup, serializeGroups } from "../lib/library";
import { activeWorkspaceId, ownedWorkspace } from "../lib/workspaces";
import { uid } from "../middlewares/auth";

const router: IRouter = Router();
const UNLOCK_MINUTES = 30;

async function groupWithCount(id: number) {
  const [g] = await db.select().from(groupsTable).where(eq(groupsTable.id, id));
  return (await serializeGroups([g!]))[0]!;
}

async function workspaceGroups(userId: string) {
  const ws = await activeWorkspaceId(userId);
  return db
    .select()
    .from(groupsTable)
    .where(and(eq(groupsTable.userId, userId), eq(groupsTable.workspaceId, ws)))
    .orderBy(asc(groupsTable.position), asc(groupsTable.id));
}

router.get("/groups", async (req, res) => {
  const q = validate(ListGroupsQueryParams, req.query, res);
  if (!q) return;
  const userId = uid(req);
  if (q.all) {
    await activeWorkspaceId(userId); // adopts legacy groups
    const rows = await db
      .select()
      .from(groupsTable)
      .where(eq(groupsTable.userId, userId))
      .orderBy(asc(groupsTable.position), asc(groupsTable.id));
    res.json(await serializeGroups(rows));
    return;
  }
  res.json(await serializeGroups(await workspaceGroups(userId)));
});

router.post("/groups", async (req, res) => {
  const body = validate(CreateGroupBody, req.body, res);
  if (!body) return;
  const ws = await activeWorkspaceId(uid(req));
  const [{ max } = { max: -1 }] = await db
    .select({ max: sql<number>`coalesce(max(${groupsTable.position}), -1)` })
    .from(groupsTable)
    .where(and(eq(groupsTable.userId, uid(req)), eq(groupsTable.workspaceId, ws)));
  const [g] = await db
    .insert(groupsTable)
    .values({ userId: uid(req), workspaceId: ws, name: body.name.trim(), color: body.color ?? null, icon: body.icon ?? null, position: Number(max) + 1 })
    .returning();
  res.status(201).json(serializeGroup(g!, 0));
});

router.post("/groups/reorder", async (req, res) => {
  const body = validate(ReorderGroupsBody, req.body, res);
  if (!body) return;
  await db.transaction(async (tx) => {
    for (const [i, id] of body.ids.entries()) {
      await tx.update(groupsTable).set({ position: i }).where(and(eq(groupsTable.id, id), eq(groupsTable.userId, uid(req))));
    }
  });
  res.json(await serializeGroups(await workspaceGroups(uid(req))));
});

router.patch("/groups/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const body = validate(UpdateGroupBody, req.body, res);
  if (!body) return;
  if (!(await ownedGroup(uid(req), id))) return notFound(res, "Group not found");
  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) patch.name = body.name.trim();
  if (body.color !== undefined) patch.color = body.color;
  if (body.icon !== undefined) patch.icon = body.icon;
  if (body.workspaceId !== undefined) {
    if (!(await ownedWorkspace(uid(req), body.workspaceId))) return notFound(res, "Workspace not found");
    const [{ max } = { max: -1 }] = await db
      .select({ max: sql<number>`coalesce(max(${groupsTable.position}), -1)` })
      .from(groupsTable)
      .where(eq(groupsTable.workspaceId, body.workspaceId));
    patch.workspaceId = body.workspaceId;
    patch.position = Number(max) + 1;
  }
  if (Object.keys(patch).length) await db.update(groupsTable).set(patch).where(eq(groupsTable.id, id));
  res.json(await groupWithCount(id));
});

router.delete("/groups/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const g = await ownedGroup(uid(req), id);
  if (!g) return notFound(res, "Group not found");
  const [{ n } = { n: 0 }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(dialsTable)
    .where(eq(dialsTable.groupId, id));
  await db.delete(groupsTable).where(eq(groupsTable.id, id));
  await logActivity(uid(req), "deleted", `Deleted group "${g.name}"${Number(n) ? ` and its ${n} dial${Number(n) === 1 ? "" : "s"}` : ""}`);
  res.status(204).end();
});

router.put("/groups/:id/password", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const body = validate(SetGroupPasswordBody, req.body, res);
  if (!body) return;
  const g = await ownedGroup(uid(req), id);
  if (!g) return notFound(res, "Group not found");
  if (g.passwordHash && !verifyPassword(body.currentPassword ?? "", g.passwordHash)) {
    res.status(400).json({ error: "The current password is incorrect." });
    return;
  }
  if (body.password !== null && body.password.length < 4) {
    res.status(400).json({ error: "Use at least 4 characters for the group password." });
    return;
  }
  const patch =
    body.password === null
      ? { passwordHash: null }
      : // Locked groups can't stay publicly shared.
        { passwordHash: hashPassword(body.password), shareEnabled: false };
  await db.update(groupsTable).set(patch).where(eq(groupsTable.id, id));
  res.json(await groupWithCount(id));
});

router.post("/groups/:id/unlock", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const body = validate(UnlockGroupBody, req.body, res);
  if (!body) return;
  const g = await ownedGroup(uid(req), id);
  if (!g) return notFound(res, "Group not found");
  if (!g.passwordHash) {
    res.status(400).json({ error: "This group isn't locked." });
    return;
  }
  if (!verifyPassword(body.password, g.passwordHash)) {
    res.status(401).json({ error: "Wrong password." });
    return;
  }
  const expiresAt = new Date(Date.now() + UNLOCK_MINUTES * 60_000);
  res.json({ token: signUnlockToken(uid(req), id, expiresAt), expiresAt });
});

router.put("/groups/:id/share", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const body = validate(SetGroupSharingBody, req.body, res);
  if (!body) return;
  const g = await ownedGroup(uid(req), id);
  if (!g) return notFound(res, "Group not found");
  if (body.enabled && g.passwordHash) {
    res.status(400).json({ error: "Password-protected groups can't be shared. Remove the password first." });
    return;
  }
  await db
    .update(groupsTable)
    .set({ shareEnabled: body.enabled, shareSlug: body.enabled ? (g.shareSlug ?? randomString(12)) : g.shareSlug })
    .where(eq(groupsTable.id, id));
  res.json(await groupWithCount(id));
});

export default router;

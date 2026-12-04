import { Router, type IRouter } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, groupsTable, dialsTable, workspacesTable } from "@workspace/db";
import { CreateWorkspaceBody, UpdateWorkspaceBody } from "@workspace/api-zod";
import { idParam, notFound, validate } from "../lib/http";
import { listWorkspaceRows, ownedWorkspace, setActiveWorkspace, workspaceList } from "../lib/workspaces";
import { uid } from "../middlewares/auth";

const router: IRouter = Router();

router.get("/workspaces", async (req, res) => {
  res.json(await workspaceList(uid(req)));
});

router.post("/workspaces", async (req, res) => {
  const body = validate(CreateWorkspaceBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const rows = await listWorkspaceRows(userId);
  if (rows.length >= 12) {
    res.status(400).json({ error: "You can have up to 12 workspaces." });
    return;
  }
  const [w] = await db
    .insert(workspacesTable)
    .values({
      userId,
      name: body.name.trim(),
      icon: body.icon ?? null,
      color: body.color ?? null,
      position: rows.reduce((m, r) => Math.max(m, r.position), -1) + 1,
    })
    .returning();
  await db.insert(groupsTable).values({ userId, workspaceId: w!.id, name: "Home", icon: "lucide:house", position: 0 });
  await setActiveWorkspace(userId, w!.id);
  res.status(201).json(await workspaceList(userId));
});

router.patch("/workspaces/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const body = validate(UpdateWorkspaceBody, req.body, res);
  if (!body) return;
  if (!(await ownedWorkspace(uid(req), id))) return notFound(res, "Workspace not found");
  const patch: Record<string, unknown> = {};
  for (const k of ["icon", "color", "themeId", "backgroundLight", "backgroundDark", "autoStart", "autoEnd"] as const) {
    if (body[k] !== undefined) patch[k] = body[k];
  }
  if (body.name !== undefined) patch.name = body.name.trim();
  if (body.autoDays !== undefined) patch.autoDays = [...new Set(body.autoDays)].sort();
  if (Object.keys(patch).length) await db.update(workspacesTable).set(patch).where(eq(workspacesTable.id, id));
  res.json(await workspaceList(uid(req)));
});

router.delete("/workspaces/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const userId = uid(req);
  const rows = await listWorkspaceRows(userId);
  if (!rows.some((w) => w.id === id)) return notFound(res, "Workspace not found");
  if (rows.length === 1) {
    res.status(400).json({ error: "Keep at least one workspace." });
    return;
  }
  const heir = rows.find((w) => w.id !== id)!;
  // Empty groups are dropped; any group with links is never lost and moves to the next workspace.
  await db
    .delete(groupsTable)
    .where(
      and(
        eq(groupsTable.userId, userId),
        eq(groupsTable.workspaceId, id),
        sql`not exists (select 1 from ${dialsTable} where ${dialsTable.groupId} = ${groupsTable.id})`,
      ),
    );
  const [{ max } = { max: -1 }] = await db
    .select({ max: sql<number>`coalesce(max(${groupsTable.position}), -1)` })
    .from(groupsTable)
    .where(eq(groupsTable.workspaceId, heir.id));
  await db
    .update(groupsTable)
    .set({ workspaceId: heir.id, position: sql`${groupsTable.position} + ${Number(max) + 1}` })
    .where(and(eq(groupsTable.userId, userId), eq(groupsTable.workspaceId, id)));
  await db.delete(workspacesTable).where(eq(workspacesTable.id, id));
  res.json(await workspaceList(userId));
});

router.post("/workspaces/:id/activate", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  if (!(await ownedWorkspace(uid(req), id))) return notFound(res, "Workspace not found");
  await setActiveWorkspace(uid(req), id);
  res.json(await workspaceList(uid(req)));
});

export default router;

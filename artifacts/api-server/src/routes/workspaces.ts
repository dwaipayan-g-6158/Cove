import { Router, type IRouter } from "express";
import { groupsBasic, workspaces } from "@workspace/datastore";
import { CreateWorkspaceBody, UpdateWorkspaceBody } from "@workspace/api-zod";
import { notFound, rowIdParam, validate } from "../lib/http";
import { listWorkspaceRows, ownedWorkspace, setActiveWorkspace, workspaceList } from "../lib/workspaces";
import { store, uid } from "../middlewares/auth";

const router: IRouter = Router();

router.get("/workspaces", async (req, res) => {
  res.json(await workspaceList(uid(req)));
});

router.post("/workspaces", async (req, res) => {
  const body = validate(CreateWorkspaceBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const st = store(req);
  const rows = await listWorkspaceRows(userId);
  if (rows.length >= 12) {
    res.status(400).json({ error: "You can have up to 12 workspaces." });
    return;
  }
  const w = await workspaces.create(st, userId, {
    name: body.name.trim(),
    icon: body.icon ?? null,
    color: body.color ?? null,
    position: rows.reduce((m, r) => Math.max(m, r.position), -1) + 1,
  });
  await groupsBasic.create(st, userId, { workspaceId: w.id, name: "Home", icon: "lucide:house", position: 0 });
  await setActiveWorkspace(userId, w.id);
  res.status(201).json(await workspaceList(userId));
});

router.patch("/workspaces/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const body = validate(UpdateWorkspaceBody, req.body, res);
  if (!body) return;
  if (!(await ownedWorkspace(uid(req), id))) return notFound(res, "Workspace not found");
  const patch: Parameters<typeof workspaces.update>[2] = {};
  for (const k of ["icon", "color", "themeId", "backgroundLight", "backgroundDark", "autoStart", "autoEnd"] as const) {
    if (body[k] !== undefined) patch[k] = body[k] ?? null;
  }
  if (body.name !== undefined) patch.name = body.name.trim();
  if (body.autoDays !== undefined) patch.autoDays = [...new Set(body.autoDays)].sort();
  if (Object.keys(patch).length) await workspaces.update(store(req), id, patch);
  res.json(await workspaceList(uid(req)));
});

router.delete("/workspaces/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const userId = uid(req);
  const st = store(req);
  const rows = await listWorkspaceRows(userId);
  if (!rows.some((w) => w.id === id)) return notFound(res, "Workspace not found");
  if (rows.length === 1) {
    res.status(400).json({ error: "Keep at least one workspace." });
    return;
  }
  const heir = rows.find((w) => w.id !== id)!;
  const all = await groupsBasic.listForUser(st, userId);
  const leaving = all.filter((g) => g.workspaceId === id);
  // Empty groups are dropped; any group with links is never lost and moves to the next workspace.
  const keep = await groupsBasic.withDials(st, userId, leaving.map((g) => g.id));
  await groupsBasic.remove(st, userId, leaving.filter((g) => !keep.has(g.id)).map((g) => g.id));
  const max = all.filter((g) => g.workspaceId === heir.id).reduce((m, g) => Math.max(m, g.position), -1);
  for (const g of leaving.filter((g) => keep.has(g.id))) {
    await groupsBasic.update(st, g.id, { workspaceId: heir.id, position: g.position + max + 1 });
  }
  await workspaces.remove(st, userId, id);
  res.json(await workspaceList(userId));
});

router.post("/workspaces/:id/activate", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  if (!(await ownedWorkspace(uid(req), id))) return notFound(res, "Workspace not found");
  await setActiveWorkspace(uid(req), id);
  res.json(await workspaceList(uid(req)));
});

export default router;

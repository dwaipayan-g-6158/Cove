import { Router, type IRouter } from "express";
import { currentStore, dials as dialsRepo, groups as groupsRepo, groupsBasic } from "@workspace/datastore";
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
import { notFound, rowIdParam, validate } from "../lib/http";
import { logActivity, ownedGroup, serializeGroup, serializeGroups } from "../lib/library";
import { activeWorkspaceId, ownedWorkspace } from "../lib/workspaces";
import { uid } from "../middlewares/auth";

const router: IRouter = Router();
const UNLOCK_MINUTES = 30;

async function groupWithCount(userId: string, id: string) {
  const g = await groupsRepo.owned(currentStore(), userId, id);
  return (await serializeGroups([g!]))[0]!;
}

async function workspaceGroups(userId: string) {
  return groupsRepo.inWorkspace(currentStore(), userId, await activeWorkspaceId(userId));
}

/** share_slug is a unique column in Data Store: a duplicate write throws, so retry with a new slug. */
async function enableShare(id: string): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await groupsRepo.update(currentStore(), id, { shareEnabled: true, shareSlug: randomString(12) });
      return;
    } catch (err) {
      lastErr = err;
      if (!/duplicate|unique/i.test(String((err as { code?: unknown; message?: unknown })?.code ?? "") + String((err as Error)?.message ?? ""))) throw err;
    }
  }
  throw lastErr;
}

router.get("/groups", async (req, res) => {
  const q = validate(ListGroupsQueryParams, req.query, res);
  if (!q) return;
  const userId = uid(req);
  if (q.all) {
    await activeWorkspaceId(userId); // adopts legacy groups
    res.json(await serializeGroups(await groupsBasic.listForUser(currentStore(), userId)));
    return;
  }
  res.json(await serializeGroups(await workspaceGroups(userId)));
});

router.post("/groups", async (req, res) => {
  const body = validate(CreateGroupBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const st = currentStore();
  const ws = await activeWorkspaceId(userId);
  const max = await groupsRepo.maxPosition(st, userId, ws);
  const g = await groupsRepo.create(st, userId, {
    workspaceId: ws,
    name: body.name.trim(),
    color: body.color ?? null,
    icon: body.icon ?? null,
    position: max + 1,
  });
  res.status(201).json(serializeGroup(g, 0));
});

router.post("/groups/reorder", async (req, res) => {
  const body = validate(ReorderGroupsBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const st = currentStore();
  const mine = new Set((await groupsBasic.listForUser(st, userId)).map((g) => g.id));
  for (const [i, raw] of (body.ids as Array<string | number>).entries()) {
    const id = String(raw);
    if (mine.has(id)) await groupsRepo.update(st, id, { position: i });
  }
  res.json(await serializeGroups(await workspaceGroups(userId)));
});

router.patch("/groups/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const body = validate(UpdateGroupBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const st = currentStore();
  if (!(await ownedGroup(userId, id))) return notFound(res, "Group not found");
  const patch: Parameters<typeof groupsRepo.update>[2] = {};
  if (body.name !== undefined) patch.name = body.name.trim();
  if (body.color !== undefined) patch.color = body.color;
  if (body.icon !== undefined) patch.icon = body.icon;
  if (body.workspaceId !== undefined && body.workspaceId !== null) {
    const wsId = String(body.workspaceId);
    if (!(await ownedWorkspace(userId, wsId))) return notFound(res, "Workspace not found");
    patch.workspaceId = wsId;
    patch.position = (await groupsRepo.maxPosition(st, userId, wsId)) + 1;
  }
  await groupsRepo.update(st, id, patch);
  res.json(await groupWithCount(userId, id));
});

router.delete("/groups/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const userId = uid(req);
  const st = currentStore();
  const g = await ownedGroup(userId, id);
  if (!g) return notFound(res, "Group not found");
  const n = (await dialsRepo.countByGroup(st, userId, [id])).get(id) ?? 0;
  await groupsRepo.removeCascade(st, userId, id);
  await logActivity(userId, "deleted", `Deleted group "${g.name}"${n ? ` and its ${n} dial${n === 1 ? "" : "s"}` : ""}`);
  res.status(204).end();
});

router.put("/groups/:id/password", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const body = validate(SetGroupPasswordBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const g = await ownedGroup(userId, id);
  if (!g) return notFound(res, "Group not found");
  if (g.passwordHash && !verifyPassword(body.currentPassword ?? "", g.passwordHash)) {
    res.status(400).json({ error: "The current password is incorrect." });
    return;
  }
  if (body.password !== null && body.password.length < 4) {
    res.status(400).json({ error: "Use at least 4 characters for the group password." });
    return;
  }
  await groupsRepo.update(
    currentStore(),
    id,
    body.password === null
      ? { passwordHash: null }
      : // Locked groups can't stay publicly shared.
        { passwordHash: hashPassword(body.password), shareEnabled: false },
  );
  res.json(await groupWithCount(userId, id));
});

router.post("/groups/:id/unlock", async (req, res) => {
  const id = rowIdParam(req, res);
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
  const id = rowIdParam(req, res);
  if (!id) return;
  const body = validate(SetGroupSharingBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const g = await ownedGroup(userId, id);
  if (!g) return notFound(res, "Group not found");
  if (body.enabled && g.passwordHash) {
    res.status(400).json({ error: "Password-protected groups can't be shared. Remove the password first." });
    return;
  }
  if (body.enabled && !g.shareSlug) await enableShare(id);
  else await groupsRepo.update(currentStore(), id, { shareEnabled: body.enabled });
  res.json(await groupWithCount(userId, id));
});

export default router;

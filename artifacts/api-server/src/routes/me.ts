import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, invitesTable, usersTable, type Invite, type User } from "@workspace/db";
import { ActivateMeBody, CreateInviteBody } from "@workspace/api-zod";
import { inviteCode } from "../lib/crypto";
import { idParam, notFound, validate } from "../lib/http";
import { ensureDefaultGroup } from "../lib/library";
import { getSettingsRow } from "../lib/settings";
import { isActivated, isSuperadmin, requireActive, uid } from "../middlewares/auth";

export function serializeMe(u: User) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    imageUrl: u.imageUrl,
    activated: isActivated(u),
    isSuperadmin: isSuperadmin(u),
    createdAt: u.createdAt,
  };
}

function inviteStatus(i: Invite): "pending" | "used" | "expired" | "revoked" {
  if (i.usedAt) return "used";
  if (i.revokedAt) return "revoked";
  if (i.expiresAt && i.expiresAt.getTime() < Date.now()) return "expired";
  return "pending";
}

async function serializeInvites(rows: Invite[]) {
  const userIds = [...new Set(rows.map((r) => r.usedBy).filter((x): x is string => !!x))];
  const users = userIds.length
    ? await db.select({ id: usersTable.id, email: usersTable.email }).from(usersTable).where(inArray(usersTable.id, userIds))
    : [];
  const emailOf = new Map(users.map((u) => [u.id, u.email]));
  return rows.map((i) => ({
    id: i.id,
    code: i.code,
    email: i.email,
    note: i.note,
    createdAt: i.createdAt,
    expiresAt: i.expiresAt,
    usedAt: i.usedAt,
    usedByEmail: i.usedBy ? (emailOf.get(i.usedBy) ?? null) : null,
    status: inviteStatus(i),
  }));
}

function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

/** Public (no sign-in) routes. */
export const publicInviteRouter: IRouter = Router();

publicInviteRouter.get("/invites/check/:code", async (req, res) => {
  const code = normalizeCode(String(req.params.code ?? ""));
  const [inv] = await db.select().from(invitesTable).where(eq(invitesTable.code, code));
  if (!inv) {
    res.json({ valid: false, reason: "That invite code doesn't exist.", inviterName: null });
    return;
  }
  const status = inviteStatus(inv);
  if (status !== "pending") {
    const reason =
      status === "used"
        ? "This invite has already been used."
        : status === "expired"
          ? "This invite has expired. Ask for a new one."
          : "This invite was cancelled.";
    res.json({ valid: false, reason, inviterName: null });
    return;
  }
  const [inviter] = await db.select({ name: usersTable.name }).from(usersTable).where(eq(usersTable.id, inv.createdBy));
  res.json({ valid: true, reason: null, inviterName: inviter?.name ?? null });
});

/** Signed-in routes that work before activation. */
export const meRouter: IRouter = Router();

meRouter.get("/me", (req, res) => {
  res.json(serializeMe(req.coveUser!));
});

meRouter.post("/me/activate", async (req, res) => {
  const body = validate(ActivateMeBody, req.body, res);
  if (!body) return;
  const user = req.coveUser!;
  if (isActivated(user)) {
    res.json(serializeMe(user));
    return;
  }
  const code = normalizeCode(body.code);
  const [inv] = await db.select().from(invitesTable).where(eq(invitesTable.code, code));
  if (!inv || inviteStatus(inv) !== "pending") {
    res.status(400).json({ error: inv ? "This invite can no longer be used." : "That invite code doesn't exist." });
    return;
  }
  if (inv.email && inv.email.toLowerCase() !== user.email.toLowerCase()) {
    res.status(400).json({ error: "This invite was issued to a different email address." });
    return;
  }
  const claimed = await db
    .update(invitesTable)
    .set({ usedAt: new Date(), usedBy: user.id })
    .where(and(eq(invitesTable.id, inv.id), isNull(invitesTable.usedAt), isNull(invitesTable.revokedAt)))
    .returning({ id: invitesTable.id });
  if (!claimed.length) {
    res.status(400).json({ error: "This invite has just been used by someone else." });
    return;
  }
  const [updated] = await db
    .update(usersTable)
    .set({ activatedAt: new Date(), invitedBy: inv.createdBy })
    .where(eq(usersTable.id, user.id))
    .returning();
  await ensureDefaultGroup(user.id);
  await getSettingsRow(user.id);
  req.coveUser = updated!;
  res.json(serializeMe(updated!));
});

/** Invites (activated users only). */
export const invitesRouter: IRouter = Router();
invitesRouter.use("/invites", requireActive);

invitesRouter.get("/invites", async (req, res) => {
  const rows = await db.select().from(invitesTable).where(eq(invitesTable.createdBy, uid(req))).orderBy(desc(invitesTable.createdAt));
  res.json(await serializeInvites(rows));
});

invitesRouter.post("/invites", async (req, res) => {
  const body = validate(CreateInviteBody, req.body, res);
  if (!body) return;
  // Keep the invite circle small: at most 50 open invites per person (superadmin unlimited).
  if (!isSuperadmin(req.coveUser)) {
    const [{ n } = { n: 0 }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(invitesTable)
      .where(and(eq(invitesTable.createdBy, uid(req)), isNull(invitesTable.usedAt), isNull(invitesTable.revokedAt)));
    if (Number(n) >= 50) {
      res.status(400).json({ error: "You have 50 unused invites already. Cancel some before creating more." });
      return;
    }
  }
  const days = body.expiresInDays ?? 14;
  let row: Invite | undefined;
  for (let attempt = 0; attempt < 5 && !row; attempt++) {
    [row] = await db
      .insert(invitesTable)
      .values({
        code: inviteCode(),
        createdBy: uid(req),
        email: body.email?.trim() || null,
        note: body.note?.trim() || null,
        expiresAt: new Date(Date.now() + days * 86_400_000),
      })
      .onConflictDoNothing()
      .returning();
  }
  if (!row) throw new Error("Could not generate a unique invite code");
  res.status(201).json((await serializeInvites([row]))[0]);
});

invitesRouter.delete("/invites/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const updated = await db
    .update(invitesTable)
    .set({ revokedAt: new Date() })
    .where(and(eq(invitesTable.id, id), eq(invitesTable.createdBy, uid(req)), isNull(invitesTable.usedAt)))
    .returning({ id: invitesTable.id });
  if (!updated.length) return notFound(res, "Invite not found or already used");
  res.status(204).end();
});

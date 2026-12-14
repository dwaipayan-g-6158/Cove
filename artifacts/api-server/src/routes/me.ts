import { Router, type IRouter, type Request, type Response } from "express";
import { invites, users, type Invite, type User } from "@workspace/datastore";
import { ActivateMeBody, CreateInviteBody } from "@workspace/api-zod";
import { inviteCode } from "../lib/crypto";
import { notFound, validate } from "../lib/http";
import { ensureDefaultGroup } from "../lib/library";
import { getSettingsRow } from "../lib/settings";
import { catalystIdentity } from "../lib/catalyst-identity";
import { CatalystUserError, deleteCatalystUser, inviteCatalystUser } from "../lib/catalyst-users";
import { logger } from "../lib/logger";
import { DOMAIN_REFUSAL, isAllowedEmail, normalizeEmail, pickActivationInvite } from "../lib/access";
import { isAppUserIdentity, NO_ACCESS } from "../lib/catalyst-session-rule";
import { endSession, isActivated, isSuperadmin, requireActive, startSession, store, uid } from "../middlewares/auth";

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

async function serializeInvites(req: Request, rows: Invite[]) {
  const userIds = [...new Set(rows.map((r) => r.usedBy).filter((x): x is string => !!x))];
  const found = await users.byIds(store(req), userIds);
  const emailOf = new Map(found.map((u) => [u.id, u.email]));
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

/**
 * Uses up the pending invite addressed to this user's email and activates them. No code to type.
 * No transactions in Data Store: claim, then re-read to detect a concurrent claim.
 */
async function activateFromEmailInvite(st: ReturnType<typeof store>, user: User): Promise<User> {
  const inv = pickActivationInvite(await invites.byEmail(st, user.email), user.email);
  if (!inv) return user;
  await invites.update(st, inv.id, { usedAt: new Date(), usedBy: user.id });
  const claimed = await invites.byCode(st, inv.code);
  if (claimed?.usedBy !== user.id) return user;
  const updated = await users.update(st, user, { activatedAt: new Date(), invitedBy: inv.createdBy });
  await ensureDefaultGroup(user.id);
  await getSettingsRow(user.id);
  return updated;
}

/** Catalyst sign-in exchange + logout (no Cove session required). */
export const authRouter: IRouter = Router();

authRouter.post("/auth/catalyst-session", async (req: Request, res: Response) => {
  const identity = await catalystIdentity(req);
  if (!identity) {
    res.status(401).json({ error: "Sign in with your Zoho account to continue." });
    return;
  }
  if (!isAppUserIdentity(identity, process.env.APP_USER_ROLE_ID)) {
    res.status(403).json({ error: NO_ACCESS });
    return;
  }
  const email = identity.email.trim().toLowerCase();
  if (!isAllowedEmail(email)) {
    res.status(403).json({ error: DOMAIN_REFUSAL });
    return;
  }
  const st = store(req);
  const name = [identity.firstName, identity.lastName].filter(Boolean).join(" ") || null;
  // Public signup is off in Catalyst; users arrive via an invite or POST /auth/join.
  let user = await users.byId(st, identity.userId);
  if (!user) {
    const byEmail = await users.byEmail(st, email);
    if (byEmail) {
      res.status(403).json({ error: NO_ACCESS });
      return;
    }
    user = await users.create(st, identity.userId, { email, emailVerified: true, name, lastSeenAt: new Date() });
  } else if (user.email !== email || (name && user.name !== name)) {
    user = await users.update(st, user, { email, name: name ?? user.name, profileSyncedAt: new Date() });
  }
  // Cove is free for allowed addresses: use a pending invite if there is one (records invitedBy),
  // otherwise activate directly.
  if (!user.activatedAt) user = await activateFromEmailInvite(st, user);
  if (!user.activatedAt) {
    user = await users.update(st, user, { activatedAt: new Date() });
    await ensureDefaultGroup(user.id);
    await getSettingsRow(user.id);
  }
  await startSession(req, res, user);
  res.json(serializeMe(user));
});

/**
 * Cheap poll target for /sign-in: always 200, so a signed-out tab doesn't log a 401 every poll.
 * The page POSTs /auth/catalyst-session only once this reports a Zoho identity.
 */
export const catalystStatusRouter: IRouter = Router();

// Mounted before the Data Store middleware, which throws when Catalyst project headers are missing.
catalystStatusRouter.get("/auth/catalyst-status", async (req: Request, res: Response) => {
  res.set("Cache-Control", "no-store");
  const identity = await catalystIdentity(req).catch(() => null);
  res.json({ zohoSignedIn: !!identity });
});

authRouter.post("/auth/logout", async (req, res) => {
  await endSession(req, res);
  res.status(204).end();
});

/** Public (no sign-in) routes. */
export const publicInviteRouter: IRouter = Router();

publicInviteRouter.get("/invites/check/:code", async (req, res) => {
  const st = store(req);
  const inv = await invites.byCode(st, normalizeCode(String(req.params.code ?? "")));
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
  const inviter = await users.byId(st, inv.createdBy);
  res.json({ valid: true, reason: null, inviterName: inviter?.name ?? null });
});

/** Simple in-memory fixed-window limiter for the public join route. */
const joinHits = new Map<string, { n: number; reset: number }>();
function joinLimited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const hit = joinHits.get(key);
  if (!hit || hit.reset < now) {
    joinHits.set(key, { n: 1, reset: now + windowMs });
    if (joinHits.size > 10_000) for (const [k, v] of joinHits) if (v.reset < now) joinHits.delete(k);
    return false;
  }
  hit.n++;
  return hit.n > max;
}

const JOIN_OK = "Check your inbox for a link to set your password, then sign in.";

/**
 * Self-service join (no invite needed). Creates the Catalyst App User so Catalyst emails the
 * set-password link. Always answers the same way so it can't be used to probe existing accounts.
 */
publicInviteRouter.post("/auth/join", async (req, res) => {
  const email = normalizeEmail((req.body as { email?: unknown } | undefined)?.email);
  if (!email) {
    res.status(400).json({ error: "Enter your email address." });
    return;
  }
  if (!isAllowedEmail(email)) {
    res.status(400).json({ error: DOMAIN_REFUSAL });
    return;
  }
  if (joinLimited(`ip:${req.ip ?? "?"}`, 10, 60 * 60_000) || joinLimited(`email:${email}`, 3, 60 * 60_000)) {
    res.status(429).json({ error: "Too many attempts. Try again later." });
    return;
  }
  const st = store(req);
  if (!(await users.byEmail(st, email))) {
    try {
      await inviteCatalystUser(email);
    } catch (err) {
      // Already-existing Catalyst users are fine (they can just sign in); hide the difference.
      if (!(err instanceof CatalystUserError)) throw err;
      logger.info({ err: err.message }, "auth/join: Catalyst user not created");
    }
  }
  res.json({ ok: true, message: JOIN_OK });
});

/** Signed-in routes that work before activation. */
export const meRouter: IRouter = Router();

meRouter.get("/me", (req, res) => {
  res.json(serializeMe(req.coveUser!));
});

meRouter.post("/me/activate", async (req, res) => {
  const body = validate(ActivateMeBody, req.body, res);
  if (!body) return;
  const st = store(req);
  const user = req.coveUser!;
  if (!isAllowedEmail(user.email)) {
    res.status(403).json({ error: DOMAIN_REFUSAL });
    return;
  }
  if (isActivated(user)) {
    res.json(serializeMe(user));
    return;
  }
  const inv = await invites.byCode(st, normalizeCode(body.code));
  if (!inv || inviteStatus(inv) !== "pending") {
    res.status(400).json({ error: inv ? "This invite can no longer be used." : "That invite code doesn't exist." });
    return;
  }
  if (inv.email && inv.email.toLowerCase() !== user.email.toLowerCase()) {
    res.status(400).json({ error: "This invite was issued to a different email address." });
    return;
  }
  // No transactions in Data Store: claim, then re-read to detect a concurrent claim.
  await invites.update(st, inv.id, { usedAt: new Date(), usedBy: user.id });
  const claimed = await invites.byCode(st, inv.code);
  if (claimed?.usedBy !== user.id) {
    res.status(400).json({ error: "This invite has just been used by someone else." });
    return;
  }
  const updated = await users.update(st, user, { activatedAt: new Date(), invitedBy: inv.createdBy });
  await ensureDefaultGroup(user.id);
  await getSettingsRow(user.id);
  req.coveUser = updated;
  res.json(serializeMe(updated));
});

/** Invites (activated users only). */
export const invitesRouter: IRouter = Router();
invitesRouter.use("/invites", requireActive);

invitesRouter.get("/invites", async (req, res) => {
  res.json(await serializeInvites(req, await invites.byCreator(store(req), uid(req))));
});

invitesRouter.post("/invites", async (req, res) => {
  const body = validate(CreateInviteBody, req.body, res);
  if (!body) return;
  const st = store(req);
  if (!isSuperadmin(req.coveUser)) {
    const open = (await invites.byCreator(st, uid(req))).filter((i) => !i.usedAt && !i.revokedAt);
    if (open.length >= 50) {
      res.status(400).json({ error: "You have 50 unused invites already. Cancel some before creating more." });
      return;
    }
  }
  const days = body.expiresInDays ?? 14;
  const email = normalizeEmail(body.email);
  if (!email) {
    res.status(400).json({ error: "Enter the email address of the person you're inviting." });
    return;
  }
  if (!isAllowedEmail(email)) {
    res.status(400).json({ error: DOMAIN_REFUSAL });
    return;
  }
  // The invite also creates the Catalyst App User (Catalyst mails the set-password link), so nobody
  // has to add them in the Console. Done BEFORE the row is written so a refusal leaves no half-made invite.
  {
    if (await users.byEmail(st, email)) {
      res.status(400).json({ error: "That person already has a Cove account." });
      return;
    }
    try {
      await inviteCatalystUser(email);
    } catch (err) {
      if (err instanceof CatalystUserError) {
        res.status(400).json({ error: err.message });
        return;
      }
      throw err;
    }
  }
  let row: Invite | undefined;
  for (let attempt = 0; attempt < 5 && !row; attempt++) {
    try {
      row = await invites.create(st, {
        code: inviteCode(),
        createdBy: uid(req),
        email,
        note: body.note?.trim() || null,
        expiresAt: new Date(Date.now() + days * 86_400_000),
      });
    } catch {
      /* unique code collision: retry */
    }
  }
  if (!row) throw new Error("Could not generate a unique invite code");
  res.status(201).json((await serializeInvites(req, [row]))[0]);
});

invitesRouter.delete("/invites/:id", async (req, res) => {
  const inviteId = String(req.params.id ?? "");
  if (!/^\d{1,20}$/.test(inviteId)) return notFound(res, "Invite not found or already used");
  const st = store(req);
  const inv = await invites.byIdForCreator(st, inviteId, uid(req));
  if (!inv || inv.usedAt) return notFound(res, "Invite not found or already used");
  await invites.update(st, inv.id, { revokedAt: new Date() });
  // Remove the Catalyst user this invite created, unless that address already joined Cove. Not awaited:
  // the revoke stands either way, and a failure is logged with the Console step.
  const email = inv.email;
  if (email && !(await users.byEmail(st, email))) {
    void deleteCatalystUser(email).catch((err: unknown) => logger.warn({ err: (err as Error).message, inviteId }, "Catalyst user not removed on revoke"));
  }
  res.status(204).end();
});

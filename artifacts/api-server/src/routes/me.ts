import { Router, type IRouter, type Request, type Response } from "express";
import { users, type User } from "@workspace/datastore";
import { ensureDefaultGroup } from "../lib/library";
import { getSettingsRow } from "../lib/settings";
import { catalystIdentity } from "../lib/catalyst-identity";
import { CatalystUserError, inviteCatalystUser } from "../lib/catalyst-users";
import { logger } from "../lib/logger";
import { DOMAIN_REFUSAL, isAllowedEmail, normalizeEmail } from "../lib/access";
import { isAppUserIdentity, NO_ACCESS } from "../lib/catalyst-session-rule";
import { endSession, isActivated, isSuperadmin, startSession, store } from "../middlewares/auth";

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
  // Public signup is off in Catalyst; users arrive via POST /auth/join.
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
  // Cove is free for allowed addresses: activate on first sign-in.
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
export const publicJoinRouter: IRouter = Router();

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

// Same answer for a new address and an existing one (no probing), so it only promises what is true of both: Catalyst mails a link to a NEW address, and sends nothing to one that already has a user.
const JOIN_OK = "If this address is new, Catalyst emails it a link to set a password.";

/**
 * Self-service join. Creates the Catalyst App User so Catalyst emails the set-password link.
 * Always answers the same way so it can't be used to probe existing accounts.
 */
publicJoinRouter.post("/auth/join", async (req, res) => {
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

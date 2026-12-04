import type { NextFunction, Request, Response } from "express";
import { clerkClient, getAuth } from "@clerk/express";
import { eq } from "drizzle-orm";
import { apiTokensTable, db, usersTable, type User } from "@workspace/db";
import { sha256 } from "../lib/crypto";
import { logger } from "../lib/logger";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      coveUser?: User;
      coveViaToken?: boolean;
    }
  }
}

const PROFILE_REFRESH_MS = 6 * 60 * 60 * 1000;
const SEEN_THROTTLE_MS = 5 * 60 * 1000;

function superadminEmails(): string[] {
  return (process.env.COVE_SUPERADMIN_EMAILS ?? "")
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** Hidden platform superadmin: verified email listed in the COVE_SUPERADMIN_EMAILS secret. */
export function isSuperadmin(user: User | undefined): boolean {
  if (!user || !user.emailVerified) return false;
  return superadminEmails().includes(user.email.toLowerCase());
}

export function isActivated(user: User): boolean {
  return !!user.activatedAt || isSuperadmin(user);
}

async function fetchClerkProfile(clerkUserId: string) {
  const cu = await clerkClient.users.getUser(clerkUserId);
  const primary = cu.emailAddresses.find((e) => e.id === cu.primaryEmailAddressId) ?? cu.emailAddresses[0];
  const name = [cu.firstName, cu.lastName].filter(Boolean).join(" ") || cu.username || null;
  return {
    email: primary?.emailAddress ?? "",
    emailVerified: primary?.verification?.status === "verified",
    name,
    imageUrl: cu.imageUrl ?? null,
  };
}

async function userFromToken(raw: string): Promise<User | null> {
  const [tok] = await db.select().from(apiTokensTable).where(eq(apiTokensTable.tokenHash, sha256(raw)));
  if (!tok) return null;
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, tok.userId));
  if (!user) return null;
  const now = Date.now();
  if (!tok.lastUsedAt || now - tok.lastUsedAt.getTime() > SEEN_THROTTLE_MS) {
    await db.update(apiTokensTable).set({ lastUsedAt: new Date() }).where(eq(apiTokensTable.id, tok.id));
  }
  if (!user.lastSeenAt || now - user.lastSeenAt.getTime() > SEEN_THROTTLE_MS) {
    const [updated] = await db.update(usersTable).set({ lastSeenAt: new Date() }).where(eq(usersTable.id, user.id)).returning();
    return updated ?? user;
  }
  return user;
}

async function userFromClerk(req: Request): Promise<User | null> {
  const auth = getAuth(req);
  const clerkUserId = auth?.userId;
  if (!clerkUserId) return null;
  const claims = auth.sessionClaims as Record<string, unknown> | null | undefined;
  const localId = (typeof claims?.userId === "string" && claims.userId) || clerkUserId;

  let [user] = await db.select().from(usersTable).where(eq(usersTable.id, localId));
  if (!user) {
    const profile = await fetchClerkProfile(clerkUserId);
    [user] = await db
      .insert(usersTable)
      .values({ id: localId, ...profile, lastSeenAt: new Date() })
      .onConflictDoNothing()
      .returning();
    if (!user) [user] = await db.select().from(usersTable).where(eq(usersTable.id, localId));
    return user ?? null;
  }
  const now = Date.now();
  const patch: Partial<User> = {};
  if (now - user.profileSyncedAt.getTime() > PROFILE_REFRESH_MS) {
    try {
      Object.assign(patch, await fetchClerkProfile(clerkUserId), { profileSyncedAt: new Date() });
    } catch (err) {
      logger.warn({ err }, "Could not refresh Clerk profile");
    }
  }
  if (!user.lastSeenAt || now - user.lastSeenAt.getTime() > SEEN_THROTTLE_MS) patch.lastSeenAt = new Date();
  if (Object.keys(patch).length) {
    [user] = await db.update(usersTable).set(patch).where(eq(usersTable.id, localId)).returning();
  }
  return user ?? null;
}

/**
 * Local dev login (AUTH_MODE=dev): every non-token request is signed in as DEV_USER_EMAIL,
 * an activated, verified local user. Refused when NODE_ENV=production.
 */
export const DEV_AUTH = process.env.AUTH_MODE === "dev";
if (DEV_AUTH && process.env.NODE_ENV === "production") {
  throw new Error("AUTH_MODE=dev must not be used with NODE_ENV=production");
}
if (DEV_AUTH) logger.warn("AUTH_MODE=dev: Clerk is bypassed and all requests use the local dev user");

const DEV_USER_ID = "dev-local-user";
let devUser: User | null = null;

async function devLocalUser(): Promise<User | null> {
  if (devUser) return devUser;
  const email = (process.env.DEV_USER_EMAIL || "dev@localhost").trim().toLowerCase();
  // DEV_USER_NAME (optional) is the display name; when set it is kept in sync on every start.
  const configuredName = process.env.DEV_USER_NAME?.trim() || null;
  const now = new Date();
  [devUser] = await db
    .insert(usersTable)
    .values({ id: DEV_USER_ID, email, emailVerified: true, name: configuredName ?? "Dev User", activatedAt: now, lastSeenAt: now })
    .onConflictDoUpdate({
      target: usersTable.id,
      set: { email, emailVerified: true, lastSeenAt: now, ...(configuredName ? { name: configuredName } : {}) },
    })
    .returning();
  if (devUser && !devUser.activatedAt) {
    [devUser] = await db.update(usersTable).set({ activatedAt: now }).where(eq(usersTable.id, DEV_USER_ID)).returning();
  }
  return devUser ?? null;
}

/** Accepts a Clerk session cookie (web) or a personal token "Bearer cove_..." (extension/desktop). */
export async function requireUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authz = req.headers.authorization;
  let user: User | null = null;
  if (authz?.startsWith("Bearer cove_")) {
    user = await userFromToken(authz.slice("Bearer ".length).trim());
    req.coveViaToken = true;
  } else if (DEV_AUTH) {
    user = await devLocalUser();
  } else {
    user = await userFromClerk(req);
  }
  if (!user) {
    res.status(401).json({ error: "Sign in required" });
    return;
  }
  req.coveUser = user;
  next();
}

export function requireActive(req: Request, res: Response, next: NextFunction): void {
  if (!req.coveUser || !isActivated(req.coveUser)) {
    res.status(403).json({ error: "Your account is not activated yet. Redeem an invite code to continue." });
    return;
  }
  next();
}

/** Vault routes: everyone except the superadmin gets a plain 404, so the area stays invisible. */
export function requireSuperadmin(req: Request, res: Response, next: NextFunction): void {
  if (!isSuperadmin(req.coveUser)) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  next();
}

export function uid(req: Request): string {
  return req.coveUser!.id;
}

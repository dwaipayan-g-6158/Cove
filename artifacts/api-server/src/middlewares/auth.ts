import type { NextFunction, Request, Response } from "express";
import { randomBytes } from "node:crypto";
import { type Store, apiTokens, sessions, users, type User } from "@workspace/datastore";
import { sha256 } from "../lib/crypto";
import { requestStore } from "../lib/data-backend";
import { logger } from "../lib/logger";
import { isAllowedEmail } from "../lib/access";
import { configuredHosts } from "../lib/catalyst-identity";

export type { User };

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      coveUser?: User;
      coveViaToken?: boolean;
      store?: Store;
    }
  }
}

const SEEN_THROTTLE_MS = 5 * 60 * 1000;
export const SESSION_COOKIE = "__Host-cove_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Per-request Data Store handle (admin scope; every repo query filters by user_key). */
export function store(req: Request): Store {
  if (!req.store) req.store = requestStore(req);
  return req.store;
}

function superadminEmails(): string[] {
  return (process.env.COVE_SUPERADMIN_EMAILS ?? "")
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** Hidden platform superadmin: verified email listed in COVE_SUPERADMIN_EMAILS. */
export function isSuperadmin(user: User | undefined): boolean {
  if (!user || !user.emailVerified) return false;
  return superadminEmails().includes(user.email.toLowerCase());
}

/** Activated = signed in once (or superadmin) AND an allowed company address. Local dev mode skips the domain rule. */
export function isActivated(user: User): boolean {
  if (!DEV_AUTH && !isAllowedEmail(user.email)) return false;
  return !!user.activatedAt || isSuperadmin(user);
}

function readCookie(req: Request, name: string): string | null {
  const fromParser = (req as Request & { cookies?: Record<string, string> }).cookies?.[name];
  if (fromParser) return fromParser;
  const raw = req.headers.cookie ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

async function touchSeen(st: Store, user: User): Promise<User> {
  if (user.lastSeenAt && Date.now() - user.lastSeenAt.getTime() < SEEN_THROTTLE_MS) return user;
  return users.update(st, user, { lastSeenAt: new Date() });
}

async function userFromToken(st: Store, raw: string): Promise<User | null> {
  const tok = await apiTokens.byHash(st, sha256(raw));
  if (!tok) return null;
  const user = await users.byId(st, tok.userId);
  if (!user) return null;
  if (!tok.lastUsedAt || Date.now() - tok.lastUsedAt.getTime() > SEEN_THROTTLE_MS) await apiTokens.touch(st, tok.id);
  return touchSeen(st, user);
}

async function userFromSession(req: Request, st: Store): Promise<User | null> {
  const raw = readCookie(req, SESSION_COOKIE);
  if (!raw) return null;
  const sess = await sessions.byHash(st, sha256(raw));
  if (!sess || sess.expiresAt.getTime() < Date.now()) return null;
  const user = await users.byId(st, sess.userKey);
  return user ? touchSeen(st, user) : null;
}

/** Issue the app session cookie after a verified Catalyst sign-in. */
export async function startSession(req: Request, res: Response, user: User): Promise<void> {
  const raw = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await sessions.create(store(req), { tokenHash: sha256(raw), userKey: user.id, expiresAt });
  res.cookie(SESSION_COOKIE, raw, { httpOnly: true, secure: true, sameSite: "lax", path: "/", expires: expiresAt });
}

export async function endSession(req: Request, res: Response): Promise<void> {
  const raw = readCookie(req, SESSION_COOKIE);
  if (raw) await sessions.removeByHash(store(req), sha256(raw));
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: true, sameSite: "lax", path: "/" });
}

/**
 * Local dev login (AUTH_MODE=dev): every non-token request is signed in as DEV_USER_EMAIL.
 * Refused when NODE_ENV=production. Needs a Data Store: COVE_DATA=memory, or Catalyst credentials.
 */
export const DEV_AUTH = process.env.AUTH_MODE === "dev";
if (DEV_AUTH && process.env.NODE_ENV === "production") {
  throw new Error("AUTH_MODE=dev must not be used with NODE_ENV=production");
}
if (DEV_AUTH) logger.warn("AUTH_MODE=dev: Catalyst sign-in is bypassed and all requests use the local dev user");

async function devLocalUser(st: Store): Promise<User | null> {
  const email = (process.env.DEV_USER_EMAIL || "dev@localhost").trim().toLowerCase();
  const name = process.env.DEV_USER_NAME?.trim() || "Dev User";
  const existing = await users.byId(st, "dev-local-user");
  if (existing) return existing.activatedAt ? existing : users.update(st, existing, { activatedAt: new Date() });
  return users.create(st, "dev-local-user", { email, emailVerified: true, name, activatedAt: new Date() });
}

/** Accepts the Cove session cookie (web) or a personal token "Bearer cove_..." (extension/desktop). */
export async function requireUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  const st = store(req);
  const authz = req.headers.authorization;
  let user: User | null = null;
  try {
    if (authz?.startsWith("Bearer cove_")) {
      user = await userFromToken(st, authz.slice("Bearer ".length).trim());
      req.coveViaToken = true;
    } else if (DEV_AUTH) {
      user = await devLocalUser(st);
    } else {
      user = await userFromSession(req, st);
    }
  } catch (err) {
    logger.error({ err }, "Auth lookup failed");
    res.status(503).json({ error: "Sign-in is temporarily unavailable" });
    return;
  }
  if (!user) {
    res.status(401).json({ error: "Sign in required" });
    return;
  }
  req.coveUser = user;
  next();
}

/** Reject cross-site state-changing requests (cookie auth). Compares host only. */
export function sameOrigin(req: Request, res: Response, next: NextFunction): void {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method) || req.headers.authorization?.startsWith("Bearer cove_")) return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  try {
    const configured = configuredHosts();
    const allowed = configured.length ? configured : [(req.headers.host ?? "").toLowerCase().replace(/:443$/, "")];
    if (allowed.includes(new URL(origin).host.toLowerCase())) return next();
  } catch {
    /* fall through */
  }
  res.status(403).json({ error: "Cross-origin request refused" });
}

export function requireActive(req: Request, res: Response, next: NextFunction): void {
  if (!req.coveUser || !isActivated(req.coveUser)) {
    res.status(403).json({ error: "You don't have access to Cove yet. Cove is open to @zohocorp.com addresses: join from the sign-in page." });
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

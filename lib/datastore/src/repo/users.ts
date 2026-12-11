import type { Store } from "../client";
import { id, q } from "../zcql";
import { T } from "../tables";

// Same camelCase shape the routes used with Drizzle, so callers keep compiling.
export type User = {
  id: string; // Catalyst user id (user_key)
  rowId: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  imageUrl: string | null;
  activatedAt: Date | null;
  invitedBy: string | null;
  profileSyncedAt: Date;
  lastSeenAt: Date | null;
  createdAt: Date;
};

export type Invite = {
  id: string;
  code: string;
  createdBy: string;
  email: string | null;
  note: string | null;
  expiresAt: Date | null;
  usedAt: Date | null;
  usedBy: string | null;
  revokedAt: Date | null;
  createdAt: Date;
};

export type ApiToken = {
  id: string;
  userId: string;
  name: string;
  prefix: string;
  tokenHash: string;
  lastUsedAt: Date | null;
  createdAt: Date;
};

type Raw = Record<string, unknown>;
const d = (v: unknown): Date | null => (v ? new Date(String(v)) : null);
const s = (v: unknown): string | null => (v == null || v === "" ? null : String(v));

function toUser(r: Raw): User {
  return {
    id: String(r.user_key),
    rowId: String(r.id),
    email: String(r.email ?? ""),
    emailVerified: r.email_verified === true,
    name: s(r.display_name),
    imageUrl: s(r.image_url),
    activatedAt: d(r.activated_at),
    invitedBy: s(r.invited_by),
    profileSyncedAt: d(r.profile_synced_at) ?? new Date(0),
    lastSeenAt: d(r.last_seen_at),
    createdAt: d(r.created_at) ?? new Date(0),
  };
}

function toInvite(r: Raw): Invite {
  return {
    id: String(r.id),
    code: String(r.code),
    createdBy: String(r.created_by),
    email: s(r.email),
    note: s(r.note),
    expiresAt: d(r.expires_at),
    usedAt: d(r.used_at),
    usedBy: s(r.used_by),
    revokedAt: d(r.revoked_at),
    createdAt: d(r.created_at) ?? new Date(0),
  };
}

function toToken(r: Raw): ApiToken {
  return {
    id: String(r.id),
    userId: String(r.user_key),
    name: String(r.token_name ?? ""),
    prefix: String(r.prefix ?? ""),
    tokenHash: String(r.token_hash),
    lastUsedAt: d(r.last_used_at),
    createdAt: d(r.created_at) ?? new Date(0),
  };
}

type UserPatch = Partial<Omit<User, "id" | "rowId" | "createdAt">>;

function userCols(p: UserPatch): Raw {
  return {
    email: p.email?.toLowerCase(),
    email_verified: p.emailVerified,
    display_name: p.name,
    image_url: p.imageUrl,
    activated_at: p.activatedAt,
    invited_by: p.invitedBy,
    profile_synced_at: p.profileSyncedAt,
    last_seen_at: p.lastSeenAt,
  };
}

export const users = {
  async byId(st: Store, userKey: string): Promise<User | null> {
    const r = await st.first(T.users, `user_key = ${q(userKey)}`);
    return r ? toUser(r) : null;
  },
  async byEmail(st: Store, email: string): Promise<User | null> {
    const r = await st.first(T.users, `email = ${q(email.trim().toLowerCase())}`);
    return r ? toUser(r) : null;
  },
  async byIds(st: Store, keys: string[]): Promise<User[]> {
    if (!keys.length) return [];
    const rows = await st.select(T.users, `user_key IN (${keys.map(q).join(", ")})`);
    return rows.map(toUser);
  },
  async create(st: Store, userKey: string, p: UserPatch & { email: string }): Promise<User> {
    const now = new Date();
    const r = await st.insert(T.users, {
      user_key: userKey,
      ...userCols({ profileSyncedAt: now, ...p }),
      created_at: now,
    });
    return toUser(r);
  },
  async update(st: Store, user: User, p: UserPatch): Promise<User> {
    const r = await st.update(T.users, user.rowId, userCols(p));
    return toUser({ ...r, user_key: user.id });
  },
};

export const invites = {
  async byCode(st: Store, code: string): Promise<Invite | null> {
    const r = await st.first(T.invites, `code = ${q(code)}`);
    return r ? toInvite(r) : null;
  },
  async byEmail(st: Store, email: string): Promise<Invite[]> {
    const rows = await st.select(T.invites, `email = ${q(email.trim().toLowerCase())}`, "ROWID ASC");
    return rows.map(toInvite);
  },
  async byCreator(st: Store, userKey: string): Promise<Invite[]> {
    const rows = await st.select(T.invites, `created_by = ${q(userKey)}`, "ROWID DESC");
    return rows.map(toInvite);
  },
  async byIdForCreator(st: Store, inviteId: string, userKey: string): Promise<Invite | null> {
    const r = await st.first(T.invites, `ROWID = ${id(inviteId)} AND created_by = ${q(userKey)}`);
    return r ? toInvite(r) : null;
  },
  async create(st: Store, v: { code: string; createdBy: string; email: string | null; note: string | null; expiresAt: Date }): Promise<Invite> {
    const r = await st.insert(T.invites, {
      code: v.code,
      created_by: v.createdBy,
      email: v.email?.toLowerCase() ?? null,
      note: v.note,
      expires_at: v.expiresAt,
      created_at: new Date(),
    });
    return toInvite(r);
  },
  async update(st: Store, inviteId: string, p: { usedAt?: Date; usedBy?: string; revokedAt?: Date }): Promise<Invite> {
    const r = await st.update(T.invites, inviteId, { used_at: p.usedAt, used_by: p.usedBy, revoked_at: p.revokedAt });
    return toInvite(r);
  },
};

export const apiTokens = {
  async list(st: Store, userKey: string): Promise<ApiToken[]> {
    const rows = await st.select(T.apiTokens, `user_key = ${q(userKey)}`, "ROWID DESC");
    return rows.map(toToken);
  },
  async create(st: Store, v: { userKey: string; name: string; prefix: string; tokenHash: string }): Promise<ApiToken> {
    const r = await st.insert(T.apiTokens, {
      user_key: v.userKey,
      token_name: v.name,
      prefix: v.prefix,
      token_hash: v.tokenHash,
      created_at: new Date(),
    });
    return toToken(r);
  },
  /** Returns false when the token doesn't exist or belongs to someone else. */
  async remove(st: Store, userKey: string, tokenId: string): Promise<boolean> {
    const where = `ROWID = ${id(tokenId)} AND user_key = ${q(userKey)}`;
    if (!(await st.first(T.apiTokens, where))) return false;
    await st.remove(T.apiTokens, where);
    return true;
  },
  async byHash(st: Store, hash: string): Promise<ApiToken | null> {
    const r = await st.first(T.apiTokens, `token_hash = ${q(hash)}`);
    return r ? toToken(r) : null;
  },
  async touch(st: Store, tokenId: string): Promise<void> {
    await st.update(T.apiTokens, tokenId, { last_used_at: new Date() });
  },
};

export type Session = { id: string; userKey: string; expiresAt: Date };

export const sessions = {
  async create(st: Store, v: { tokenHash: string; userKey: string; expiresAt: Date }): Promise<void> {
    await st.insert(T.sessions, { token_hash: v.tokenHash, user_key: v.userKey, expires_at: v.expiresAt, created_at: new Date() });
  },
  async byHash(st: Store, hash: string): Promise<Session | null> {
    const r = await st.first(T.sessions, `token_hash = ${q(hash)}`);
    if (!r) return null;
    return { id: String(r.id), userKey: String(r.user_key), expiresAt: d(r.expires_at) ?? new Date(0) };
  },
  async removeByHash(st: Store, hash: string): Promise<void> {
    await st.remove(T.sessions, `token_hash = ${q(hash)}`);
  },
};

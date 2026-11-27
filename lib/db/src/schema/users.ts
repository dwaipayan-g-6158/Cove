import { pgTable, text, timestamp, boolean, serial, integer, index, uniqueIndex } from "drizzle-orm/pg-core";

// Users are keyed by their Clerk user id. A row is created on first sign-in.
export const usersTable = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  emailVerified: boolean("email_verified").notNull().default(false),
  name: text("name"),
  imageUrl: text("image_url"),
  // Invite-only: null until an invite code is redeemed.
  activatedAt: timestamp("activated_at", { withTimezone: true }),
  invitedBy: text("invited_by"),
  profileSyncedAt: timestamp("profile_synced_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type User = typeof usersTable.$inferSelect;

export const invitesTable = pgTable(
  "invites",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    createdBy: text("created_by").notNull(),
    email: text("email"),
    note: text("note"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    usedAt: timestamp("used_at", { withTimezone: true }),
    usedBy: text("used_by"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("invites_code_idx").on(t.code), index("invites_created_by_idx").on(t.createdBy)],
);

export type Invite = typeof invitesTable.$inferSelect;

// Personal access tokens for the browser extension and the desktop app.
export const apiTokensTable = pgTable(
  "api_tokens",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    tokenHash: text("token_hash").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("api_tokens_hash_idx").on(t.tokenHash), index("api_tokens_user_idx").on(t.userId)],
);

export type ApiToken = typeof apiTokensTable.$inferSelect;

// Every superadmin access to another user's data is written here.
export const adminAuditTable = pgTable(
  "admin_audit_log",
  {
    id: serial("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    actorEmail: text("actor_email").notNull(),
    action: text("action").notNull(),
    targetUserId: text("target_user_id"),
    targetEmail: text("target_email"),
    detail: text("detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("admin_audit_created_idx").on(t.createdAt)],
);

export const activityTable = pgTable(
  "activity",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    message: text("message").notNull(),
    dialId: integer("dial_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("activity_user_created_idx").on(t.userId, t.createdAt)],
);

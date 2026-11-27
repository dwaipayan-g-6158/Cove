import { pgTable, text, timestamp, serial, integer, index, jsonb } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

// Per-user preferences (appearance, layout, focus) plus the encrypted BYOK AI key.
export const userSettingsTable = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  prefs: jsonb("prefs").$type<Record<string, unknown>>().notNull().default({}),
  aiProvider: text("ai_provider"),
  aiModel: text("ai_model"),
  aiKeyEncrypted: text("ai_key_encrypted"),
  aiKeyHint: text("ai_key_hint"),
  lastAutoSnapshotAt: timestamp("last_auto_snapshot_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type UserSettings = typeof userSettingsTable.$inferSelect;

export const restorePointsTable = pgTable(
  "restore_points",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    note: text("note"),
    kind: text("kind").notNull(),
    counts: jsonb("counts").$type<{ groups: number; dials: number; collections: number; tags: number }>().notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("restore_points_user_idx").on(t.userId, t.createdAt)],
);

export type RestorePointRow = typeof restorePointsTable.$inferSelect;

export const jobsTable = pgTable(
  "jobs",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    status: text("status").notNull().default("queued"),
    total: integer("total").notNull().default(0),
    processed: integer("processed").notNull().default(0),
    failed: integer("failed").notNull().default(0),
    message: text("message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("jobs_user_idx").on(t.userId, t.createdAt)],
);

export type JobRow = typeof jobsTable.$inferSelect;

export const aiConversationsTable = pgTable(
  "ai_conversations",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ai_conversations_user_idx").on(t.userId)],
);

export const aiMessagesTable = pgTable(
  "ai_messages",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => aiConversationsTable.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    content: text("content").notNull(),
    citedDialIds: integer("cited_dial_ids").array().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ai_messages_conversation_idx").on(t.conversationId)],
);

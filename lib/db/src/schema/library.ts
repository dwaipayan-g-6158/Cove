import {
  pgTable,
  text,
  timestamp,
  boolean,
  serial,
  integer,
  index,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users";

// Workspaces ("Work", "Personal") each hold their own groups and wallpaper.
export const workspacesTable = pgTable(
  "workspaces",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    icon: text("icon"),
    color: text("color"),
    position: integer("position").notNull().default(0),
    backgroundLight: text("background_light"),
    backgroundDark: text("background_dark"),
    // Optional daily window ("HH:MM") in which the app switches to this workspace on its own.
    autoStart: text("auto_start"),
    autoEnd: text("auto_end"),
    autoDays: integer("auto_days").array().notNull().default([1, 2, 3, 4, 5]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("workspaces_user_idx").on(t.userId)],
);

export type Workspace = typeof workspacesTable.$inferSelect;

export const groupsTable = pgTable(
  "groups",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    workspaceId: integer("workspace_id").references(() => workspacesTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color"),
    icon: text("icon"),
    position: integer("position").notNull().default(0),
    passwordHash: text("password_hash"),
    shareEnabled: boolean("share_enabled").notNull().default(false),
    shareSlug: text("share_slug"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("groups_user_idx").on(t.userId), uniqueIndex("groups_share_slug_idx").on(t.shareSlug)],
);

export type Group = typeof groupsTable.$inferSelect;

export const dialsTable = pgTable(
  "dials",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    groupId: integer("group_id").references(() => groupsTable.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    normalizedUrl: text("normalized_url").notNull(),
    title: text("title").notNull(),
    // True when the user typed the title; enrichment must not overwrite it.
    titleLocked: boolean("title_locked").notNull().default(false),
    description: text("description"),
    notes: text("notes"),
    // Saved for later triage; inbox links have no group until they are sorted.
    inbox: boolean("inbox").notNull().default(false),
    domain: text("domain").notNull(),
    faviconUrl: text("favicon_url"),
    thumbnailUrl: text("thumbnail_url"),
    thumbnailSource: text("thumbnail_source").notNull().default("none"),
    category: text("category"),
    contentType: text("content_type"),
    tags: text("tags").array().notNull().default([]),
    pinned: boolean("pinned").notNull().default(false),
    position: integer("position").notNull().default(0),
    visitCount: integer("visit_count").notNull().default(0),
    lastVisitedAt: timestamp("last_visited_at", { withTimezone: true }),
    healthStatus: text("health_status").notNull().default("unchecked"),
    httpStatus: integer("http_status"),
    finalUrl: text("final_url"),
    healthCheckedAt: timestamp("health_checked_at", { withTimezone: true }),
    healthNote: text("health_note"),
    enrichmentStatus: text("enrichment_status").notNull().default("pending"),
    pageText: text("page_text"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("dials_user_idx").on(t.userId),
    index("dials_group_idx").on(t.groupId),
    index("dials_user_norm_idx").on(t.userId, t.normalizedUrl),
    index("dials_enrichment_idx").on(t.enrichmentStatus),
    index("dials_user_inbox_idx").on(t.userId, t.inbox),
  ],
);

export type Dial = typeof dialsTable.$inferSelect;

export const collectionsTable = pgTable(
  "collections",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    color: text("color"),
    icon: text("icon"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("collections_user_idx").on(t.userId)],
);

export type Collection = typeof collectionsTable.$inferSelect;

export const collectionItemsTable = pgTable(
  "collection_items",
  {
    collectionId: integer("collection_id")
      .notNull()
      .references(() => collectionsTable.id, { onDelete: "cascade" }),
    dialId: integer("dial_id")
      .notNull()
      .references(() => dialsTable.id, { onDelete: "cascade" }),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.collectionId, t.dialId] }), index("collection_items_dial_idx").on(t.dialId)],
);

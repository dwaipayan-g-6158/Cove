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
  real,
  jsonb,
  customType,
} from "drizzle-orm/pg-core";

// Postgres full-text search vector (never read back into the app; only matched in SQL).
const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

export type SiteBlockKind = "nav" | "side" | "hero" | "img" | "btn" | "head" | "text";
/** One part of a page's first screen. x/y/w/h are percentages of the viewport (0-100). */
export interface SiteBlock {
  k: SiteBlockKind;
  x: number;
  y: number;
  w: number;
  h: number;
  c: string | null;
}
export interface SiteLayoutData {
  v: 1;
  bg: string | null;
  blocks: SiteBlock[];
}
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
    // Optional theme override while this workspace is active (null = the user's main theme).
    themeId: text("theme_id"),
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
    // The site's own colour (#rrggbb) for minimal tile pictures, from its theme-color or rendered background.
    siteColor: text("site_color"),
    // Whether the page itself is dark, when known (from the rendered background or color-scheme).
    siteDark: boolean("site_dark"),
    // Where the main parts of the page sit (numbers and #rrggbb only), for minimal tile pictures.
    siteLayout: jsonb("site_layout").$type<SiteLayoutData>(),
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
    // Detected page language (ISO 639-1, e.g. "en", "zh"), when known.
    lang: text("lang"),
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

// Search index: each dial's text split into passages (ord 0 is a title/notes summary).
// `embedding` is filled only when an embeddings provider is configured.
export const dialPassagesTable = pgTable(
  "dial_passages",
  {
    id: serial("id").primaryKey(),
    dialId: integer("dial_id")
      .notNull()
      .references(() => dialsTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    ord: integer("ord").notNull(),
    heading: text("heading"),
    text: text("text").notNull(),
    charStart: integer("char_start").notNull().default(-1),
    embedding: real("embedding").array(),
  },
  (t) => [index("dial_passages_dial_idx").on(t.dialId), index("dial_passages_user_idx").on(t.userId)],
);

export type DialPassage = typeof dialPassagesTable.$inferSelect;

// Full-text index of each dial (weighted: title A, tags/domain B, notes/description/url C, page text D).
// Kept in its own table so listing dials never drags the (large) vectors along.
export const dialSearchTable = pgTable(
  "dial_search",
  {
    dialId: integer("dial_id")
      .primaryKey()
      .references(() => dialsTable.id, { onDelete: "cascade" }),
    doc: tsvector("doc").notNull(),
    // First letters of the words in the title, domain and tags ("gd" for Google Drive), for initials search.
    initials: text("initials").notNull().default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("dial_search_doc_idx").using("gin", t.doc)],
);

// Which link you opened from Spotlight for a query, so "d" can come to mean "the D link I always open".
export const searchSelectionsTable = pgTable(
  "search_selections",
  {
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    queryNorm: text("query_norm").notNull(),
    dialId: integer("dial_id")
      .notNull()
      .references(() => dialsTable.id, { onDelete: "cascade" }),
    count: integer("count").notNull().default(1),
    lastAt: timestamp("last_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.queryNorm, t.dialId] }), index("search_selections_user_idx").on(t.userId, t.lastAt)],
);

export const searchHistoryTable = pgTable(
  "search_history",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    query: text("query").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("search_history_user_idx").on(t.userId, t.createdAt)],
);

// "Pin this result" for a query (matched on the lower-cased, trimmed query).
export const searchPinsTable = pgTable(
  "search_pins",
  {
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    queryNorm: text("query_norm").notNull(),
    dialId: integer("dial_id")
      .notNull()
      .references(() => dialsTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.queryNorm, t.dialId] })],
);

// Saved searches, synced across devices. queryNorm dedupes case/whitespace variants.
export const savedSearchesTable = pgTable(
  "saved_searches",
  {
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    queryNorm: text("query_norm").notNull(),
    query: text("query").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.queryNorm] }), index("saved_searches_user_idx").on(t.userId, t.createdAt)],
);

// "Never show this domain" in search.
export const searchBlockedDomainsTable = pgTable(
  "search_blocked_domains",
  {
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.domain] })],
);

// Catalyst Data Store tables for the Cove project (Development: project 31210000001765420).
// Table names are case-sensitive in ZCQL. Every user-owned table carries `user_key`
// (the Catalyst user id) and every query on it MUST filter by `user_key`.
// Timestamps are `datetime` columns written as UTC "YYYY-MM-DD HH:mm:ss" (ISO is
// rejected with INVALID_INPUT); codec.ts converts both ways. Lists and objects are JSON text.

export const T = {
  users: "users",
  invites: "invites",
  apiTokens: "api_tokens",
  adminAudit: "admin_audit_log",
  activity: "activity",
  sessions: "sessions",
  workspaces: "workspaces",
  groups: "dial_groups", // "groups" is a SQL keyword
  dials: "dials",
  collections: "collections",
  collectionItems: "collection_items", // pk = `${collectionId}:${dialId}`
  passages: "dial_passages",
  searchSelections: "search_selections", // pk = `${userKey}:${queryNorm}:${dialId}`
  searchHistory: "search_history",
  searchPins: "search_pins", // pk = `${userKey}:${queryNorm}:${dialId}`
  savedSearches: "saved_searches", // pk = `${userKey}:${queryNorm}`
  blockedDomains: "search_blocked_domains", // pk = `${userKey}:${domain}`
  userSettings: "user_settings",
  restorePoints: "restore_points", // snapshot body lives in Stratus at snapshot_key
  jobs: "jobs",
  aiConversations: "ai_conversations",
  aiMessages: "ai_messages",
} as const;

export type TableName = (typeof T)[keyof typeof T];

/** Boolean columns per table (Data Store returns them as "true"/"false" strings). */
export const BOOL_COLUMNS: Partial<Record<TableName, string[]>> = {
  users: ["email_verified"],
  dial_groups: ["share_enabled"],
  dials: ["title_locked", "inbox", "pinned"],
};

/** JSON-encoded text columns per table. */
export const JSON_COLUMNS: Partial<Record<TableName, string[]>> = {
  workspaces: ["auto_days"],
  dials: ["tags", "site_layout"],
  dial_passages: ["embedding"],
  user_settings: ["prefs"],
  restore_points: ["counts"],
  ai_messages: ["cited_dial_ids"],
};

export const STRATUS_BUCKET = process.env.APP_STRATUS_BUCKET ?? "cove-assets";

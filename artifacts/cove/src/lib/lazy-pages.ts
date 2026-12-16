import { lazy } from "react";

// Pages that are rarely the first thing opened load on demand, so the first download stays small.
// Home and /spotlight (what a signed-in user, and the tray window, open first) and the public pages stay in the entry script: see App.tsx.
// One loader per page module. pageLoaders is what the idle prefetch walks, so the service worker caches every chunk for offline use.
const load = {
  inbox: () => import("@/pages/inbox"),
  library: () => import("@/pages/library"),
  collections: () => import("@/pages/collections"),
  rediscover: () => import("@/pages/rediscover"),
  health: () => import("@/pages/health"),
  assistant: () => import("@/pages/assistant"),
  restore: () => import("@/pages/restore"),
  import: () => import("@/pages/import"),
  settings: () => import("@/pages/settings"),
  vault: () => import("@/pages/vault"),
};

export const pageLoaders: (() => Promise<unknown>)[] = Object.values(load);

export const InboxPage = lazy(load.inbox);
export const LibraryPage = lazy(load.library);
export const CollectionsPage = lazy(() => load.collections().then((m) => ({ default: m.CollectionsPage })));
export const CollectionDetailPage = lazy(() => load.collections().then((m) => ({ default: m.CollectionDetailPage })));
export const RediscoverPage = lazy(load.rediscover);
export const HealthPage = lazy(load.health);
export const AssistantPage = lazy(load.assistant);
export const RestorePage = lazy(load.restore);
export const ImportPage = lazy(load.import);
export const SettingsPage = lazy(load.settings);
export const VaultPage = lazy(() => load.vault().then((m) => ({ default: m.VaultPage })));
export const VaultUserPage = lazy(() => load.vault().then((m) => ({ default: m.VaultUserPage })));
export const VaultAuditPage = lazy(() => load.vault().then((m) => ({ default: m.VaultAuditPage })));
export const VaultBookmarksPage = lazy(() => load.vault().then((m) => ({ default: m.VaultBookmarksPage })));

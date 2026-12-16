import { lazy } from "react";
import { recoverChunkLoad } from "@/lib/chunk-recovery";

// Pages that are rarely the first thing opened load on demand, so the first download stays small.
// Home and /spotlight (what a signed-in user, and the tray window, open first) and the public pages stay in the entry script: see App.tsx.
// One loader per page module. pageLoaders is what the idle prefetch walks, so the service worker caches every chunk for offline use.
// The pages themselves load through recoverChunkLoad (a missing script after a deploy reloads the tab once); the prefetch does not.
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

export const InboxPage = lazy(recoverChunkLoad(load.inbox));
export const LibraryPage = lazy(recoverChunkLoad(load.library));
export const CollectionsPage = lazy(recoverChunkLoad(() => load.collections().then((m) => ({ default: m.CollectionsPage }))));
export const CollectionDetailPage = lazy(recoverChunkLoad(() => load.collections().then((m) => ({ default: m.CollectionDetailPage }))));
export const RediscoverPage = lazy(recoverChunkLoad(load.rediscover));
export const HealthPage = lazy(recoverChunkLoad(load.health));
export const AssistantPage = lazy(recoverChunkLoad(load.assistant));
export const RestorePage = lazy(recoverChunkLoad(load.restore));
export const ImportPage = lazy(recoverChunkLoad(load.import));
export const SettingsPage = lazy(recoverChunkLoad(load.settings));
export const VaultPage = lazy(recoverChunkLoad(() => load.vault().then((m) => ({ default: m.VaultPage }))));
export const VaultUserPage = lazy(recoverChunkLoad(() => load.vault().then((m) => ({ default: m.VaultUserPage }))));
export const VaultAuditPage = lazy(recoverChunkLoad(() => load.vault().then((m) => ({ default: m.VaultAuditPage }))));
export const VaultBookmarksPage = lazy(recoverChunkLoad(() => load.vault().then((m) => ({ default: m.VaultBookmarksPage }))));

import { lazy, type ComponentType } from "react";
import { recoverChunkLoad } from "@/lib/chunk-recovery";
import { pageLoader, remembered } from "@/lib/page-loader";

// Pages that are rarely the first thing opened load on demand, so the first download stays small.
// Home and /spotlight (what a signed-in user, and the tray window, open first) and the public pages stay in the entry script: see App.tsx.
// One source per page module. pageLoaders is what the idle prefetch walks, so the service worker caches every chunk for offline use; it loads
// through the same sources, so a prefetched page opens without the loading state.
// The pages themselves load through recoverChunkLoad (a missing script after a deploy reloads the tab once); the prefetch does not.
const inbox = remembered(() => import("@/pages/inbox"));
const library = remembered(() => import("@/pages/library"));
const collections = remembered(() => import("@/pages/collections"));
const rediscover = remembered(() => import("@/pages/rediscover"));
const health = remembered(() => import("@/pages/health"));
const assistant = remembered(() => import("@/pages/assistant"));
const restore = remembered(() => import("@/pages/restore"));
const importPage = remembered(() => import("@/pages/import"));
const settings = remembered(() => import("@/pages/settings"));
const vault = remembered(() => import("@/pages/vault"));

export const pageLoaders: (() => Promise<unknown>)[] = [inbox, library, collections, rediscover, health, assistant, restore, importPage, settings, vault].map((s) => s.load);

const page = <M, P>(src: { load: () => Promise<M>; peek: () => M | undefined }, pick: (m: M) => ComponentType<P>) =>
  lazy(pageLoader(src, pick, recoverChunkLoad) as () => Promise<{ default: ComponentType<P> }>);

export const InboxPage = page(inbox, (m) => m.default);
export const LibraryPage = page(library, (m) => m.default);
export const CollectionsPage = page(collections, (m) => m.CollectionsPage);
export const CollectionDetailPage = page(collections, (m) => m.CollectionDetailPage);
export const RediscoverPage = page(rediscover, (m) => m.default);
export const HealthPage = page(health, (m) => m.default);
export const AssistantPage = page(assistant, (m) => m.default);
export const RestorePage = page(restore, (m) => m.default);
export const ImportPage = page(importPage, (m) => m.default);
export const SettingsPage = page(settings, (m) => m.default);
export const VaultPage = page(vault, (m) => m.VaultPage);
export const VaultUserPage = page(vault, (m) => m.VaultUserPage);
export const VaultAuditPage = page(vault, (m) => m.VaultAuditPage);
export const VaultBookmarksPage = page(vault, (m) => m.VaultBookmarksPage);

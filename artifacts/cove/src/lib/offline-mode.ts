import type { QueryClient } from "@tanstack/react-query";
import { isNetworkError, restoreSnapshot, type SnapshotStore } from "./offline-cache";

export interface OnlineSource {
  isOnline(): boolean;
  setOnline(online: boolean): void;
}

interface Deps {
  qc: QueryClient;
  store: SnapshotStore;
  /** TanStack's onlineManager: setting it offline pauses queries, and back online refetches the active ones. */
  online: OnlineSource;
  /** True when the server answers. */
  probe: () => Promise<boolean>;
  every?: number;
  timers?: { set(fn: () => void, ms: number): number; clear(id: number): void };
}

/**
 * Offline mode. The browser's own offline flag is not enough (Wi-Fi with no internet says "online"), so a request that fails
 * before any answer counts as offline too: the client is paused, the saved snapshot is restored (once), and the server is probed
 * until it answers.
 */
export function createOfflineMode({ qc, store, online, probe, every = 5000, timers }: Deps) {
  const t = timers ?? { set: (fn: () => void, ms: number) => window.setTimeout(fn, ms), clear: (id: number) => window.clearTimeout(id) };
  const listeners = new Set<() => void>();
  let restoring: Promise<boolean> | undefined;
  let settled = false;
  let probing: number | undefined;

  const restore = () =>
    (restoring ??= restoreSnapshot(qc, store).finally(() => {
      settled = true;
      listeners.forEach((l) => l());
    }));

  const probeSoon = () => {
    if (probing !== undefined) return;
    probing = t.set(async () => {
      probing = undefined;
      if (online.isOnline()) return; // the browser says it is back; a request that still fails starts this again
      if (await probe().catch(() => false)) online.setOnline(true);
      else probeSoon();
    }, every);
  };

  return {
    restore,
    /** Start checking the server. A failed request does this itself; the app calls it when the browser's own flag said offline before any request. */
    probeSoon,
    restoreSettled: () => settled,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** Called for every failed query. */
    onQueryError(error: unknown, queryKey: readonly unknown[]) {
      if (queryKey[0] === "/api/me" && (error as { status?: number } | null)?.status === 401) {
        void store.clear().catch(() => undefined); // the session is over: the saved copy goes with it
        return;
      }
      if (!isNetworkError(error)) return;
      online.setOnline(false);
      void restore();
      probeSoon();
    },
  };
}

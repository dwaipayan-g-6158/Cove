import { MutationCache, QueryCache, QueryClient, onlineManager } from "@tanstack/react-query";
import { isOfflineQuery, startPersisting } from "./offline-cache";
import { createOfflineMode } from "./offline-mode";
import { idbSnapshotStore } from "./offline-store";

// The one QueryClient, with offline reading (see docs/superpowers/specs/2026-12-17-offline-read-only-design.md).
// A failed request marks the client offline and restores the saved copy; mutations fail at once instead of waiting for the network.
let mode: ReturnType<typeof createOfflineMode>;

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (error, query) => mode.onQueryError(error, query.queryKey) }),
  mutationCache: new MutationCache({ onError: (error) => mode.onQueryError(error, []) }),
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false }, mutations: { networkMode: "always" } },
});

async function serverAnswers(): Promise<boolean> {
  try {
    const res = await fetch("/api/healthz", { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(4000) });
    return res.ok;
  } catch {
    return false;
  }
}

export const offlineMode = (mode = createOfflineMode({ qc: queryClient, store: idbSnapshotStore, online: onlineManager, probe: serverAnswers }));

let stopSaving = startPersisting(queryClient, idbSnapshotStore);

/** The browser is offline at start (no signal at all): put the saved copy back before the first draw, for at most `maxWaitMs`. */
export async function prepareOffline(maxWaitMs = 2000): Promise<void> {
  if (navigator.onLine !== false) return;
  onlineManager.setOnline(false); // TanStack assumes it is online until an event says otherwise
  offlineMode.probeSoon(); // no request will fail to start this: the flag may be wrong, so ask the server
  await Promise.race([offlineMode.restore(), new Promise((resolve) => setTimeout(resolve, maxWaitMs))]);
}

/** Signing out: stop saving and delete the copy. */
export async function forgetOfflineCopy(): Promise<void> {
  stopSaving();
  await idbSnapshotStore.clear().catch(() => undefined);
}

/**
 * A group's password was set or removed: what is in memory or saved about its links may now be locked content. Everything but who you are
 * and your settings goes back to "not loaded" (the queries on screen load again, and the server now hides the locked group), the saved
 * copy is deleted, and saving starts again from those answers. A query on screen that is waiting for an unlock would otherwise keep
 * its old links in memory and save them again, so they are reset, not just refetched.
 */
export async function resetOfflineCopy(): Promise<void> {
  stopSaving();
  try {
    void queryClient.resetQueries({ predicate: (q) => isOfflineQuery(q.queryKey) && q.queryKey[0] !== "/api/me" && q.queryKey[0] !== "/api/settings" });
    await idbSnapshotStore.clear().catch(() => undefined);
  } finally {
    stopSaving = startPersisting(queryClient, idbSnapshotStore);
  }
}

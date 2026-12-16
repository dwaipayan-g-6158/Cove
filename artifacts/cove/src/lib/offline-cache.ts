import { dehydrate, hydrate, type DehydratedState, type QueryClient } from "@tanstack/react-query";

/**
 * A copy of what the signed-in user last loaded, kept on this device so Cove can be read offline.
 * It lives in the page (IndexedDB), like the Spotlight index; the service worker never touches /api.
 */
export interface Snapshot {
  v: 1;
  savedAt: number;
  /** Whose data this is: the `/api/me` email when it was saved. */
  email: string;
  state: DehydratedState;
}

export interface SnapshotStore {
  get(): Promise<Snapshot | undefined>;
  set(snapshot: Snapshot): Promise<void>;
  clear(): Promise<void>;
}

export const OFFLINE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

// The user's own libraries and settings only. Not the Vault (other people's libraries), tokens, the assistant, search history,
// activity, exports or jobs; the search index has a store of its own.
const PATHS = [
  "/api/me", "/api/settings", "/api/groups", "/api/dials", "/api/workspaces", "/api/collections",
  "/api/library/summary", "/api/library/facets", "/api/tags", "/api/search/saved", "/api/rediscover", "/api/link-health", "/api/restore-points",
];

export function isOfflineQuery(key: readonly unknown[]): boolean {
  const head = key[0];
  if (typeof head !== "string" || !PATHS.some((p) => head === p || head.startsWith(p + "/"))) return false;
  // A query made with a group's unlock token holds that group's links, and its key holds the token: it must not outlive the session.
  const params = key[1];
  return !(params && typeof params === "object" && "unlockToken" in params);
}

/** fetch() failed before any answer: no network, or the server cannot be reached. Not a 401 or a 500. */
export function isNetworkError(e: unknown): boolean {
  return e instanceof TypeError && !e.message.startsWith("customFetch:");
}

export async function saveSnapshot(qc: QueryClient, store: SnapshotStore, now: () => number = Date.now): Promise<boolean> {
  const me = qc.getQueryData<{ email?: string }>(["/api/me"]);
  if (!me?.email) return false;
  const state = dehydrate(qc, { shouldDehydrateQuery: (q) => q.state.status === "success" && isOfflineQuery(q.queryKey) });
  await store.set({ v: 1, savedAt: now(), email: me.email, state });
  return true;
}

/** Puts the saved data into the client. False (never an error) when there is none, it is too old, or the store is broken. */
export async function restoreSnapshot(
  qc: QueryClient,
  store: SnapshotStore,
  now: () => number = Date.now,
  maxAge: number = OFFLINE_MAX_AGE_MS,
): Promise<boolean> {
  try {
    const snap = await store.get();
    if (!snap || snap.v !== 1) return false;
    if (now() - snap.savedAt > maxAge) {
      await store.clear();
      return false;
    }
    hydrate(qc, snap.state);
    return true;
  } catch {
    return false;
  }
}

/**
 * Saves `delay` ms after the last query that succeeded. A restore is not a success, so old data never gets a new date.
 * Returns a function that stops it.
 */
export function startPersisting(qc: QueryClient, store: SnapshotStore, opts: { delay?: number; now?: () => number } = {}): () => void {
  const { delay = 1000, now = Date.now } = opts;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsubscribe = qc.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    clearTimeout(timer);
    timer = setTimeout(() => { saveSnapshot(qc, store, now).catch(() => undefined); }, delay);
  });
  return () => { clearTimeout(timer); unsubscribe(); };
}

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

/** Whose copy a client's restored data came from, so it is not saved under the next person's name. */
const restoredFor = new WeakMap<QueryClient, string>();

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
  // One link's own record is the edit drawer's data (editing needs a connection anyway). It is also saved under a key with no unlock token
  // even when the link is in a locked group (a refresh sets it), and nothing removes it when the link is deleted.
  if (head.startsWith("/api/dials/") && head !== "/api/dials/duplicates") return false;
  const params = key[1];
  if (params && typeof params === "object") {
    // A query made with a group's unlock token holds that group's links, and its key holds the token: it must not outlive the session.
    if ("unlockToken" in params) return false;
    // What was typed into a search box is search history.
    const q = (params as { q?: unknown }).q;
    if (typeof q === "string" && q !== "") return false;
  }
  return true;
}

type Saved = DehydratedState["queries"][number];

/** A list of one group's links, when the copy itself knows that group is locked. The server would hide those links now. */
function lockedGroupLists(queries: Saved[]): Saved[] {
  const groups = queries.find((q) => q.queryKey[0] === "/api/groups")?.state.data;
  const locked = new Set(Array.isArray(groups) ? groups.filter((g) => g?.isLocked).map((g) => String(g.id)) : []);
  return queries.filter((q) => {
    const groupId = (q.queryKey[1] as { groupId?: unknown } | undefined)?.groupId;
    return typeof groupId === "string" && locked.has(groupId);
  });
}

/** fetch() failed before any answer: no network, or the server cannot be reached. Not a 401 or a 500. */
export function isNetworkError(e: unknown): boolean {
  return e instanceof TypeError && !e.message.startsWith("customFetch:");
}

/**
 * Saves what this session loaded, and keeps what an earlier copy of the same person's held for queries this session has not loaded
 * (a launch that never opened the library must not erase it), each for `maxAge` from when it was loaded. This session's answer always wins.
 */
export async function saveSnapshot(
  qc: QueryClient,
  store: SnapshotStore,
  now: () => number = Date.now,
  maxAge: number = OFFLINE_MAX_AGE_MS,
  /** Asked again just before writing: false once saving has been stopped, even if this save began earlier. */
  stillWanted: () => boolean = () => true,
): Promise<boolean> {
  const me = qc.getQueryData<{ email?: string }>(["/api/me"]);
  // Who you are failed to load (a 401 ends the session): its old data is still there, but the copy was just deleted and must stay deleted.
  if (!me?.email || qc.getQueryState(["/api/me"])?.status === "error") return false;
  const owner = restoredFor.get(qc);
  if (owner !== undefined && owner !== me.email) {
    // Somebody else's session answered after somebody's copy was restored: that data is not theirs to keep, and neither is the copy.
    restoredFor.delete(qc);
    void qc.resetQueries({ predicate: (q) => isOfflineQuery(q.queryKey) && q.queryKey[0] !== "/api/me" });
    await store.clear();
    return false;
  }
  const fresh = dehydrate(qc, { shouldDehydrateQuery: (q) => q.state.status === "success" && isOfflineQuery(q.queryKey) });
  const at = now();
  const earlier = await store.get().catch(() => undefined);
  const loaded = new Set(fresh.queries.map((q) => q.queryHash));
  const kept = earlier && earlier.v === 1 && earlier.email === me.email
    ? earlier.state.queries.filter((q) => !loaded.has(q.queryHash) && isOfflineQuery(q.queryKey) && at - q.state.dataUpdatedAt <= maxAge)
    : [];
  const all = [...fresh.queries, ...kept];
  const hidden = new Set(lockedGroupLists(all));
  if (!stillWanted()) return false;
  await store.set({ v: 1, savedAt: at, email: me.email, state: { ...fresh, queries: all.filter((q) => !hidden.has(q)) } });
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
    const current = qc.getQueryData<{ email?: string }>(["/api/me"])?.email;
    if (current && current !== snap.email) {
      await store.clear(); // somebody else's copy: the session that is open now is not theirs
      return false;
    }
    hydrate(qc, { ...snap.state, queries: snap.state.queries.filter((q) => now() - q.state.dataUpdatedAt <= maxAge) });
    restoredFor.set(qc, snap.email);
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
  let live = true;
  const unsubscribe = qc.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    clearTimeout(timer);
    timer = setTimeout(() => { saveSnapshot(qc, store, now, OFFLINE_MAX_AGE_MS, () => live).catch(() => undefined); }, delay);
  });
  return () => { live = false; clearTimeout(timer); unsubscribe(); };
}

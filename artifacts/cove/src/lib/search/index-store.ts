// The on-device copy of the library. A slim record per link lives in IndexedDB (not localStorage, so
// it isn't capped at a few hundred links), is loaded into an in-memory engine once, and is refreshed
// from the server in the background. It never holds locked groups or sites hidden from search.
import { getSearchIndex, type SearchIndexItem } from "@workspace/api-client-react";
import { SearchEngine } from "./engine";

const DB_NAME = "cove-search";
const STORE = "kv";
const KEY = "index";
const LEGACY_KEY = "cove:spotlight-index:v1";
/** How long a loaded copy is trusted before Spotlight asks the server whether anything changed. */
const REFRESH_MS = 30_000;

interface Stored {
  userId: string;
  version: string;
  savedAt: number;
  items: SearchIndexItem[];
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  dbPromise ??= new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

class IndexStore {
  readonly engine = new SearchEngine();
  /** Bumped whenever the engine's contents change, so React can re-run a search. */
  revision = 0;
  private userId: string | null = null;
  private version = "";
  private lastFetch = 0;
  private generation = 0;
  private inflight: Promise<void> | null = null;
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getRevision = (): number => this.revision;

  private bump(): void {
    this.revision += 1;
    for (const fn of this.listeners) fn();
  }

  /** Make the copy belong to this user: load the saved one, then refresh it if it's stale. */
  async ensure(userId: string): Promise<void> {
    if (this.userId !== userId) {
      this.userId = userId;
      this.version = "";
      this.lastFetch = 0;
      this.generation += 1;
      this.engine.clear();
      this.bump();
      try {
        localStorage.removeItem(LEGACY_KEY);
      } catch {
        // Storage disabled: nothing to clean up.
      }
      const gen = this.generation;
      const saved = await run<Stored | undefined>("readonly", (s) => s.get(KEY));
      if (gen === this.generation && saved && saved.userId === userId && Array.isArray(saved.items)) {
        this.engine.load(saved.items);
        this.version = saved.version;
        this.bump();
      }
    }
    if (Date.now() - this.lastFetch > REFRESH_MS) await this.refresh();
  }

  /** Ask the server for the slim library (cheap when nothing changed: the browser revalidates by ETag). */
  refresh(): Promise<void> {
    if (this.inflight) return this.inflight;
    const userId = this.userId;
    if (!userId) return Promise.resolve();
    const gen = this.generation;
    this.inflight = (async () => {
      try {
        const data = await getSearchIndex();
        if (gen !== this.generation) return;
        this.lastFetch = Date.now();
        if (data.version === this.version && this.engine.size) return;
        this.engine.load(data.items);
        this.version = data.version;
        this.bump();
        void run("readwrite", (s) => s.put({ userId, version: data.version, savedAt: Date.now(), items: data.items } satisfies Stored, KEY));
      } catch {
        // Offline or the server is down: keep whatever copy we have.
      } finally {
        this.inflight = null;
      }
    })();
    return this.inflight;
  }

  /** Forget everything (sign-out or a different account). */
  async clear(): Promise<void> {
    this.generation += 1;
    this.userId = null;
    this.version = "";
    this.lastFetch = 0;
    this.engine.clear();
    this.bump();
    try {
      localStorage.removeItem(LEGACY_KEY);
    } catch {
      // ignore
    }
    await run("readwrite", (s) => s.delete(KEY));
  }
}

export const searchIndex = new IndexStore();

export function clearSearchIndex(): void {
  void searchIndex.clear();
}

import type { Snapshot, SnapshotStore } from "./offline-cache";

// The saved copy of what the signed-in user last loaded (see offline-cache.ts). IndexedDB, like the Spotlight index; it is deleted on sign-out.
const DB_NAME = "cove-offline";
const STORE = "snapshot";
const KEY = "current";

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

/** A write is done when its transaction commits (not when the request is accepted), so a delete just before a redirect is not lost. */
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      if (mode === "readonly") req.onsuccess = () => resolve(req.result);
      else tx.oncomplete = () => resolve(req.result);
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export const idbSnapshotStore: SnapshotStore = {
  async get() {
    return ((await run("readonly", (s) => s.get(KEY))) ?? undefined) as Snapshot | undefined;
  },
  async set(snapshot) {
    await run("readwrite", (s) => s.put(snapshot, KEY));
  },
  async clear() {
    await run("readwrite", (s) => s.delete(KEY));
  },
};

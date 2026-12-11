// Saved searches: synced to the server (`/search/saved`) so they follow the account across devices.
// A local copy keeps Spotlight instant and works offline; the server list wins once it loads.
import { useEffect, useSyncExternalStore } from "react";
import { addSavedSearch, removeSavedSearch, useListSavedSearches } from "@workspace/api-client-react";

const KEY = "cove:saved-searches";
const MIGRATED_KEY = "cove:saved-searches:migrated";
const MAX = 20;
const listeners = new Set<() => void>();
let cache: string[] | null = null;
let pending = 0;
let refetch: (() => void) | null = null;

const norm = (q: string) => q.trim().replace(/\s+/g, " ");

function read(): string[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    cache = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string" && !!norm(x)) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(list: string[]): void {
  cache = list;
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage full or blocked: keep in memory */ }
  listeners.forEach((l) => l());
}

/** Run a server write; while any are in flight, incoming server lists are ignored so they can't undo it. */
function sync(op: Promise<unknown>): void {
  pending++;
  op.catch(() => { /* offline: the local copy stays, next successful load reconciles */ })
    .finally(() => { pending--; if (!pending) refetch?.(); });
}

export function isSaved(query: string): boolean {
  const q = norm(query).toLowerCase();
  return read().some((s) => s.toLowerCase() === q);
}

export function saveSearch(query: string): void {
  const q = norm(query);
  if (!q || q.length > 300) return;
  write([q, ...read().filter((s) => s.toLowerCase() !== q.toLowerCase())].slice(0, MAX));
  sync(addSavedSearch({ query: q }));
}

export function removeSearch(query: string): void {
  const q = norm(query);
  write(read().filter((s) => s.toLowerCase() !== q.toLowerCase()));
  sync(removeSavedSearch({ query: q }));
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { cache = null; l(); } };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(l); window.removeEventListener("storage", onStorage); };
}

export function useSavedSearches(): string[] {
  const server = useListSavedSearches({ query: { staleTime: 30_000 } });
  refetch = () => { void server.refetch(); };

  useEffect(() => {
    if (!server.data || pending) return;
    const remote = server.data.map((s) => s.query);
    // First sync on this device: upload searches saved before syncing existed.
    if (!localStorage.getItem(MIGRATED_KEY)) {
      localStorage.setItem(MIGRATED_KEY, "1");
      const known = new Set(remote.map((q) => q.toLowerCase()));
      const missing = read().filter((q) => !known.has(q.toLowerCase()));
      if (missing.length) {
        write([...remote, ...missing].slice(0, MAX));
        missing.reverse().forEach((q) => sync(addSavedSearch({ query: q })));
        return;
      }
    }
    write(remote.slice(0, MAX));
  }, [server.data]);

  return useSyncExternalStore(subscribe, read, () => []);
}

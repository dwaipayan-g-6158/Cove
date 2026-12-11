import { AsyncLocalStorage } from "node:async_hooks";
import type { Store } from "./client";

// Carries the per-request Store through helpers that only receive a userId
// (settings, workspaces, snapshot, enrich), so their signatures stay unchanged.
const als = new AsyncLocalStorage<Store>();

export function runWithStore<T>(st: Store, fn: () => T): T {
  return als.run(st, fn);
}

/** The request's Store, or null outside a request (local dev / tests). */
export function maybeStore(): Store | null {
  return als.getStore() ?? null;
}

export function currentStore(): Store {
  const st = als.getStore();
  if (!st) throw new Error("No Data Store in context: call runWithStore() first.");
  return st;
}

import { useSyncExternalStore } from "react";
import { onlineManager } from "@tanstack/react-query";
import { offlineMode } from "./query-client";

/** True while the client is offline: no network, or the server cannot be reached. */
export function useOffline(): boolean {
  return useSyncExternalStore((onChange) => onlineManager.subscribe(onChange), () => !onlineManager.isOnline());
}

/** True once the look for a saved copy has finished (found or not). */
export function useRestoreSettled(): boolean {
  return useSyncExternalStore(offlineMode.subscribe, offlineMode.restoreSettled);
}

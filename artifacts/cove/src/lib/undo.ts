// Deferred deletes: a deleted link disappears at once, an "Undo" toast stays
// for a few seconds, and only then is the delete sent to the server. Leaving
// the page while a delete is waiting sends it immediately.
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { QueryClient } from "@tanstack/react-query";
import { BASE, invalidateLibrary } from "@/lib/cove";

const UNDO_MS = 8000;

type Pending = { ids: number[]; timer: ReturnType<typeof setTimeout> };
const pending = new Map<string, Pending>();
let hidden = new Set<number>();
const listeners = new Set<() => void>();

function emit() {
  hidden = new Set([...pending.values()].flatMap((p) => p.ids));
  listeners.forEach((l) => l());
}

function send(ids: number[], keepalive = false) {
  return fetch(`${BASE}/api/dials/bulk-action`, {
    method: "POST",
    credentials: "include",
    keepalive,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids, action: "delete" }),
  });
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    for (const [key, p] of pending) {
      clearTimeout(p.timer);
      void send(p.ids, true);
      pending.delete(key);
    }
  });
}

/** Ids currently waiting to be deleted; views filter them out. */
export function usePendingDeletes(): Set<number> {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => hidden,
  );
}

export function deleteWithUndo(qc: QueryClient, ids: number[], label: string, onUndo?: () => void) {
  if (!ids.length) return;
  const key = `${Date.now()}-${ids.join(",")}`;
  const commit = async () => {
    const p = pending.get(key);
    if (!p) return;
    pending.delete(key);
    try {
      const r = await send(p.ids);
      if (!r.ok) throw new Error(String(r.status));
    } catch {
      toast.error("Couldn't delete that. It's back in your cove.");
    }
    emit();
    void invalidateLibrary(qc);
  };
  pending.set(key, { ids, timer: setTimeout(commit, UNDO_MS) });
  emit();
  toast(label, {
    id: key,
    duration: UNDO_MS,
    icon: undefined,
    action: {
      label: "Undo",
      onClick: () => {
        const p = pending.get(key);
        if (!p) return;
        clearTimeout(p.timer);
        pending.delete(key);
        emit();
        onUndo?.();
      },
    },
  });
}

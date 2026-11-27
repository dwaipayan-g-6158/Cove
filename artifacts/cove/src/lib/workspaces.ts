import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  useListWorkspaces, getListWorkspacesQueryKey, useActivateWorkspace, type Workspace, type WorkspaceList,
} from "@workspace/api-client-react";
import { errMessage } from "@/lib/cove";

export const WORKSPACE_ICONS = [
  "lucide:house", "lucide:briefcase", "lucide:graduation-cap", "lucide:code-2", "lucide:palette", "lucide:heart",
  "lucide:plane", "lucide:gamepad-2", "lucide:moon", "lucide:sun", "lucide:building-2", "lucide:flask-conical",
];

export function useWorkspaces(enabled = true) {
  const q = useListWorkspaces({ query: { enabled, queryKey: getListWorkspacesQueryKey(), staleTime: 60_000 } });
  const active = q.data?.items.find((w) => w.id === q.data?.activeId) ?? q.data?.items[0];
  return { ...q, items: q.data?.items ?? [], active };
}

/** Switch workspace and reload everything that depends on it (groups, Home, extension new tab on next load). */
export function useSwitchWorkspace() {
  const qc = useQueryClient();
  const m = useActivateWorkspace();
  const mutate = useRef(m.mutate);
  mutate.current = m.mutate;
  return useCallback(
    (w: Pick<Workspace, "id" | "name">, opts: { quiet?: boolean; reason?: string } = {}) => {
      mutate.current(
        { id: w.id },
        {
          onSuccess: (list: WorkspaceList) => {
            qc.setQueryData(getListWorkspacesQueryKey(), list);
            localStorage.removeItem("cove.activeGroup");
            void qc.invalidateQueries({ predicate: (x) => x.queryKey[0] !== getListWorkspacesQueryKey()[0] });
            if (!opts.quiet) toast.success(`Switched to ${w.name}`, { description: opts.reason });
          },
          onError: (e) => toast.error(errMessage(e, "Couldn't switch workspace")),
        },
      );
    },
    [qc],
  );
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** Workspace whose schedule covers this moment (windows may wrap past midnight, e.g. 18:00 to 09:00). */
export function scheduledWorkspace(items: Workspace[], now = new Date()): Workspace | null {
  const mins = now.getHours() * 60 + now.getMinutes();
  for (const w of items) {
    if (!w.autoStart || !w.autoEnd) continue;
    const s = toMin(w.autoStart);
    const e = toMin(w.autoEnd);
    const wraps = e <= s;
    const inside = wraps ? mins >= s || mins < e : mins >= s && mins < e;
    // A window that started yesterday evening belongs to yesterday's weekday.
    const day = wraps && mins < e ? (now.getDay() + 6) % 7 : now.getDay();
    if (inside && w.autoDays.includes(day)) return w;
  }
  return null;
}

const AUTO_KEY = "cove.wsAuto";

/**
 * Switches workspace by time of day. It only acts when the scheduled workspace
 * changes, so a manual switch sticks until the next scheduled window begins.
 */
export function useWorkspaceAutoSwitch(enabled: boolean) {
  const { data } = useWorkspaces(enabled);
  const switchTo = useSwitchWorkspace();
  useEffect(() => {
    if (!enabled || !data) return;
    const tick = () => {
      const target = scheduledWorkspace(data.items);
      const key = target ? String(target.id) : "none";
      if (localStorage.getItem(AUTO_KEY) === key) return;
      localStorage.setItem(AUTO_KEY, key);
      if (target && target.id !== data.activeId) {
        switchTo(target, { reason: `Scheduled ${target.autoStart}–${target.autoEnd}` });
      }
    };
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, [enabled, data, switchTo]);
}

import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getGetDialQueryKey, useRecordDialVisit, useRefreshDial, type Dial } from "@workspace/api-client-react";
import { formatDistanceToNowStrict } from "date-fns";
import { openExternal } from "@/lib/desktop";
import { isNetworkError } from "@/lib/offline-cache";

export const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

export function errStatus(e: unknown): number | undefined {
  return (e as { status?: number } | null)?.status;
}
export function errMessage(e: unknown, fallback = "Something went wrong"): string {
  if (isNetworkError(e)) return "You're offline. Changes can't be saved until you're back online.";
  const d = (e as { data?: { error?: string } } | null)?.data;
  if (d && typeof d.error === "string") return d.error;
  if (e instanceof Error && e.message) return e.message;
  return fallback;
}

/**
 * Refresh a link's picture and details. The server holds the request while it fetches and screenshots the page
 * (up to ~20s), so the click is acknowledged at once with a loading toast, which then becomes the outcome.
 * mutateAsync, not mutate's callbacks: those are dropped if the page is left meanwhile, which would leave the
 * loading toast on screen for good.
 */
export function useRefreshPicture() {
  const qc = useQueryClient();
  const refresh = useRefreshDial();
  const run = (id: string) => {
    const toastId = toast.loading("Refreshing picture…");
    refresh.mutateAsync({ id }).then(
      (d) => {
        qc.setQueryData(getGetDialQueryKey(d.id), d);
        invalidateLibrary(qc);
        if (d.enrichmentStatus === "pending" || d.enrichmentStatus === "processing") {
          toast.info("Still working on it. The picture will update on its own.", { id: toastId });
        } else {
          toast.success("Picture refreshed", { id: toastId });
        }
      },
      (e) => { toast.error(errMessage(e, "Couldn't refresh the picture"), { id: toastId }); },
    );
  };
  return { run, isPending: refresh.isPending };
}

const LIB_PREFIXES = ["/api/dials", "/api/library", "/api/groups", "/api/collections", "/api/rediscover", "/api/health", "/api/tags", "/api/search", "/api/activity", "/api/jobs"];
export function invalidateLibrary(qc: QueryClient) {
  return qc.invalidateQueries({
    predicate: (q) => {
      const k = q.queryKey[0];
      return typeof k === "string" && LIB_PREFIXES.some((p) => k.startsWith(p));
    },
  });
}

export function useOpenDial() {
  const visit = useRecordDialVisit();
  const qc = useQueryClient();
  const mutateRef = useRef(visit.mutate);
  mutateRef.current = visit.mutate;
  return useCallback(
    (dial: Pick<Dial, "id" | "url">) => {
      void openExternal(dial.url);
      mutateRef.current(
        { id: dial.id },
        { onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/dials"] }) },
      );
    },
    [qc],
  );
}

export function useDebounced<T>(value: T, ms = 220): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function ago(iso: string | null | undefined): string {
  if (!iso) return "never";
  try {
    return formatDistanceToNowStrict(new Date(iso), { addSuffix: true });
  } catch {
    return "";
  }
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

/* ---------- Hidden groups on this device ---------- */
const HIDDEN_KEY = "cove.hiddenGroups";
function readHidden(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) || "[]");
    return Array.isArray(v) ? v.map(String).filter((x) => /^[0-9]+$/.test(x)) : [];
  } catch {
    return [];
  }
}
export function useHiddenGroups() {
  const [hidden, setHidden] = useState<string[]>(readHidden);
  useEffect(() => {
    const on = () => setHidden(readHidden());
    window.addEventListener("storage", on);
    window.addEventListener("cove:hidden", on);
    return () => {
      window.removeEventListener("storage", on);
      window.removeEventListener("cove:hidden", on);
    };
  }, []);
  const toggle = useCallback((id: string) => {
    const cur = readHidden();
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event("cove:hidden"));
  }, []);
  return { hidden, toggle };
}

/* ---------- Group unlock tokens ---------- */
export const unlockKey = (id: string) => `cove.unlock.${id}`;
export function getUnlockToken(id: string): string | undefined {
  return sessionStorage.getItem(unlockKey(id)) ?? undefined;
}

/* ---------- Palettes ---------- */
export const SWATCHES = ["#2E8F96", "#EE8A62", "#5E9C7A", "#D9A441", "#C9605A", "#6C7FC4", "#9A6FB0", "#5B7486"];

export const GROUP_ICONS = [
  "lucide:anchor", "lucide:briefcase", "lucide:code-2", "lucide:book-open", "lucide:newspaper", "lucide:music-2",
  "lucide:film", "lucide:shopping-bag", "lucide:palette", "lucide:graduation-cap", "lucide:plane", "lucide:utensils",
  "lucide:heart", "lucide:star", "lucide:wallet", "lucide:gamepad-2", "lucide:camera", "lucide:leaf",
  "lucide:shell", "lucide:waves", "lucide:sun", "lucide:moon", "lucide:home", "lucide:compass",
];

export const ACCENTS: { id: string; label: string; light: string; dark: string; hex: string }[] = [
  { id: "lagoon", label: "Lagoon", light: "184 62% 30%", dark: "176 52% 56%", hex: "#1D7A80" },
  { id: "apricot", label: "Apricot", light: "18 72% 52%", dark: "20 84% 66%", hex: "#E07A4A" },
  { id: "kelp", label: "Kelp", light: "152 38% 34%", dark: "150 38% 56%", hex: "#36775A" },
  { id: "tide", label: "Tide", light: "214 52% 44%", dark: "212 70% 70%", hex: "#3566A8" },
  { id: "urchin", label: "Urchin", light: "282 32% 44%", dark: "280 44% 72%", hex: "#7D4F94" },
  { id: "coral", label: "Coral", light: "354 58% 50%", dark: "354 72% 68%", hex: "#C9404F" },
];

export type BgPreset = { id: string; label: string; css: string };
export const BG_PRESETS: BgPreset[] = [
  { id: "preset:dawn", label: "Dawn", css: "radial-gradient(1200px 700px at 12% -10%, hsl(22 92% 82%) 0%, transparent 60%), radial-gradient(1000px 800px at 100% 10%, hsl(186 60% 84%) 0%, transparent 60%), linear-gradient(180deg, hsl(36 60% 95%), hsl(190 40% 94%))" },
  { id: "preset:lagoon", label: "Lagoon", css: "radial-gradient(900px 600px at 80% -10%, hsl(176 60% 78%) 0%, transparent 65%), radial-gradient(900px 700px at 0% 100%, hsl(196 60% 82%) 0%, transparent 60%), linear-gradient(160deg, hsl(184 46% 93%), hsl(198 40% 92%))" },
  { id: "preset:tidepool", label: "Tidepool", css: "radial-gradient(800px 600px at 20% 20%, hsl(152 40% 82%) 0%, transparent 60%), radial-gradient(900px 600px at 90% 80%, hsl(40 70% 85%) 0%, transparent 60%), linear-gradient(180deg, hsl(150 25% 94%), hsl(40 40% 94%))" },
  { id: "preset:shell", label: "Shell", css: "radial-gradient(1000px 700px at 50% -20%, hsl(350 70% 90%) 0%, transparent 60%), radial-gradient(800px 600px at 100% 100%, hsl(30 80% 88%) 0%, transparent 60%), linear-gradient(180deg, hsl(30 50% 96%), hsl(350 40% 95%))" },
  { id: "preset:fog", label: "Sea fog", css: "radial-gradient(1200px 800px at 50% 0%, hsl(200 30% 92%) 0%, transparent 70%), linear-gradient(180deg, hsl(200 20% 95%), hsl(195 20% 91%))" },
  { id: "preset:dusk", label: "Dusk", css: "radial-gradient(1000px 700px at 15% 0%, hsl(262 40% 26%) 0%, transparent 60%), radial-gradient(1000px 700px at 100% 100%, hsl(18 60% 26%) 0%, transparent 60%), linear-gradient(180deg, hsl(222 40% 10%), hsl(206 40% 8%))" },
  { id: "preset:abyss", label: "Abyss", css: "radial-gradient(900px 700px at 80% 0%, hsl(186 70% 18%) 0%, transparent 60%), radial-gradient(800px 700px at 0% 100%, hsl(214 60% 16%) 0%, transparent 60%), linear-gradient(180deg, hsl(208 44% 8%), hsl(206 40% 6%))" },
  { id: "preset:bioluminescence", label: "Glow tide", css: "radial-gradient(700px 500px at 30% 110%, hsl(168 70% 30% / .7) 0%, transparent 60%), radial-gradient(900px 600px at 90% -10%, hsl(200 60% 22%) 0%, transparent 60%), linear-gradient(180deg, hsl(206 44% 7%), hsl(200 40% 9%))" },
];

export function backgroundCss(value: string | null | undefined): string | null {
  if (!value) return null;
  const p = BG_PRESETS.find((b) => b.id === value);
  if (p) return p.css;
  if (/^(https?:|\/|data:)/.test(value)) return `center / cover no-repeat url("${value.replace(/"/g, "")}")`;
  return null;
}

export const FONTS = [
  "Geist", "Bricolage Grotesque", "DM Sans", "Outfit", "Plus Jakarta Sans", "Space Grotesk", "Nunito", "Fraunces", "Literata", "IBM Plex Sans",
];

export const SORT_TO_DIAL: Record<string, "manual" | "title" | "most_visited"> = {
  manual: "manual",
  alpha: "title",
  most_visited: "most_visited",
};

export const HEALTH_META: Record<string, { label: string; tone: string; icon: string; blurb: string }> = {
  ok: { label: "Healthy", tone: "text-kelp bg-kelp/12", icon: "lucide:circle-check", blurb: "Loads and reads fine" },
  redirected: { label: "Moved", tone: "text-[hsl(42_70%_40%)] dark:text-[hsl(42_80%_62%)] bg-[hsl(42_80%_58%/.14)]", icon: "lucide:corner-down-right", blurb: "Now lives at a different address" },
  broken: { label: "Broken", tone: "text-destructive bg-destructive/10", icon: "lucide:unlink", blurb: "The page is gone or erroring" },
  blocked: { label: "Blocked", tone: "text-dawn bg-dawn/14", icon: "lucide:shield-x", blurb: "The site refused our visit" },
  unreadable: { label: "Unreadable", tone: "text-[hsl(282_32%_48%)] dark:text-[hsl(280_44%_72%)] bg-[hsl(282_32%_50%/.12)]", icon: "lucide:file-question", blurb: "Loads, but has nothing to read" },
  timeout: { label: "Timed out", tone: "text-[hsl(214_52%_46%)] dark:text-[hsl(212_70%_70%)] bg-[hsl(214_52%_50%/.12)]", icon: "lucide:hourglass", blurb: "Took too long to answer" },
  unchecked: { label: "Unchecked", tone: "text-muted-foreground bg-muted", icon: "lucide:circle-dashed", blurb: "Not looked at yet" },
};

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useGetSettings, getGetSettingsQueryKey, useUpdateSettings, type Settings } from "@workspace/api-client-react";
import { ACCENTS, backgroundCss } from "@/lib/cove";
import { useWorkspaces } from "@/lib/workspaces";

type Ctx = { settings: Settings | undefined; isDark: boolean };
const AppearanceCtx = createContext<Ctx>({ settings: undefined, isDark: false });
export const useAppearance = () => useContext(AppearanceCtx);

const loadedFonts = new Set<string>(["Geist", "Bricolage Grotesque"]);
export function loadFont(family: string) {
  if (!family || loadedFonts.has(family)) return;
  loadedFonts.add(family);
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, "+")}:wght@300;400;500;600;700&display=swap`;
  document.head.appendChild(link);
}

function usePrefersDark() {
  const [dark, setDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const m = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => setDark(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return dark;
}

function hexToHsl(hex: string): string | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return `${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

/** Applies theme class, accent, and font live. Only fetches when enabled (signed in + activated). */
export function AppearanceProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const { data: settings } = useGetSettings({ query: { enabled, queryKey: getGetSettingsQueryKey() } });
  const prefersDark = usePrefersDark();
  const mode = settings?.themeMode ?? "auto";
  const isDark = mode === "dark" || (mode === "auto" && prefersDark);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);

  // Keep the saved timezone in step with this device, so Focus Mode schedules fire at local times.
  const qc = useQueryClient();
  const updateSettings = useUpdateSettings();
  const tzSynced = useRef(false);
  useEffect(() => {
    if (!settings || tzSynced.current) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    tzSynced.current = true;
    if (tz && settings.timezone !== tz) {
      updateSettings.mutate({ data: { timezone: tz } }, { onSuccess: (s) => qc.setQueryData(getGetSettingsQueryKey(), s) });
    }
  }, [settings, updateSettings, qc]);

  useEffect(() => {
    const root = document.documentElement.style;
    const a = ACCENTS.find((x) => x.id === settings?.accent);
    const hsl = a ? (isDark ? a.dark : a.light) : settings?.accent ? hexToHsl(settings.accent) : null;
    if (hsl) {
      root.setProperty("--primary", hsl);
      root.setProperty("--ring", hsl);
      root.setProperty("--sidebar-primary", hsl);
    } else {
      root.removeProperty("--primary");
      root.removeProperty("--ring");
      root.removeProperty("--sidebar-primary");
    }
  }, [settings?.accent, isDark]);

  useEffect(() => {
    const f = settings?.fontFamily;
    if (f) {
      loadFont(f);
      document.documentElement.style.setProperty("--app-font-sans", `'${f}', 'Geist', system-ui, sans-serif`);
    } else document.documentElement.style.removeProperty("--app-font-sans");
  }, [settings?.fontFamily]);

  return <AppearanceCtx.Provider value={{ settings, isDark }}>{children}</AppearanceCtx.Provider>;
}

export function BackgroundLayer() {
  const { settings, isDark } = useAppearance();
  // A workspace can carry its own wallpaper; otherwise the global one is used.
  const { active } = useWorkspaces(!!settings);
  const value = (isDark ? active?.backgroundDark : active?.backgroundLight) ?? (isDark ? settings?.backgroundDark : settings?.backgroundLight);
  const css = backgroundCss(value ?? (isDark ? "preset:abyss" : "preset:dawn"));
  const opacity = settings?.backgroundOpacity ?? 0.85;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      {css && <div className="absolute -inset-[6%] drift transition-opacity duration-700" style={{ background: css, opacity }} />}
    </div>
  );
}

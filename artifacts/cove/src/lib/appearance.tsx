import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  useGetSettings, getGetSettingsQueryKey, useUpdateSettings, type Settings, type SettingsUpdate,
} from "@workspace/api-client-react";
import { ACCENTS, backgroundCss, errMessage } from "@/lib/cove";
import { useWorkspaces } from "@/lib/workspaces";
import { saveLastAppearance } from "@/lib/last-appearance";
import {
  BRAND_ICON, appIconSvg, getTheme, isThemeId, themeCssVars, hexToHslTriplet, washSaturation, type IconPalette, type Mode, type Theme, type ThemeId,
} from "@/lib/themes";

type Ctx = {
  settings: Settings | undefined;
  isDark: boolean;
  mode: Mode;
  theme: Theme;
  /** The theme the user picked (before a workspace override or automatic High Contrast). */
  baseThemeId: ThemeId;
  /** Why the visible theme differs from the picked one, if it does. */
  overrideReason: "workspace" | "contrast" | null;
  iconPalette: IconPalette;
};
const AppearanceCtx = createContext<Ctx>({
  settings: undefined, isDark: false, mode: "light", theme: getTheme("lagoon"), baseThemeId: "lagoon", overrideReason: null, iconPalette: BRAND_ICON,
});
export const useAppearance = () => useContext(AppearanceCtx);

const loadedFonts = new Set<string>(["Geist", "Bricolage Grotesque", "Instrument Serif"]);
export function loadFont(family: string) {
  if (!family || loadedFonts.has(family)) return;
  loadedFonts.add(family);
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, "+")}:wght@300;400;500;600;700&display=swap`;
  document.head.appendChild(link);
}

function useMedia(query: string) {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const fn = () => setOn(m.matches);
    m.addEventListener("change", fn);
    return () => m.removeEventListener("change", fn);
  }, [query]);
  return on;
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
/** True when now is inside the dark window (which usually wraps past midnight, e.g. 19:00 to 07:00). */
export function inDarkWindow(start: string, end: string, now = new Date()): boolean {
  const n = now.getHours() * 60 + now.getMinutes();
  const s = toMin(start), e = toMin(end);
  return s === e ? false : s < e ? n >= s && n < e : n >= s || n < e;
}

function useMinuteTick(enabled: boolean) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => set((x) => x + 1), 60_000);
    return () => clearInterval(t);
  }, [enabled]);
}

/** Legacy accent override ("theme" or unset means the theme decides). */
function accentOverride(accent: string | undefined, dark: boolean) {
  if (!accent || accent === "theme") return null;
  const a = ACCENTS.find((x) => x.id === accent);
  if (a) return { color: dark ? a.dark : a.light, foreground: dark ? "206 44% 8%" : "180 40% 98%" };
  if (/^#[0-9a-f]{6}$/i.test(accent)) return { color: hexToHslTriplet(accent), foreground: dark ? "206 44% 8%" : "0 0% 100%" };
  return null;
}

const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Applies the theme, mode, accent, font and favicon live. Only fetches when enabled (signed in + activated). */
export function AppearanceProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const { data: settings } = useGetSettings({ query: { enabled, queryKey: getGetSettingsQueryKey() } });
  const { active: workspace } = useWorkspaces(enabled && !!settings);
  const prefersDark = useMedia("(prefers-color-scheme: dark)");
  const moreContrast = useMedia("(prefers-contrast: more)");
  const scheduled = settings?.themeMode === "auto" && !!settings?.themeSchedule;
  useMinuteTick(scheduled);

  const modeSetting = settings?.themeMode ?? "auto";
  const isDark =
    modeSetting === "dark" ||
    (modeSetting === "auto" && (scheduled ? inDarkWindow(settings!.darkStart, settings!.darkEnd) : prefersDark));
  const mode: Mode = isDark ? "dark" : "light";

  const baseThemeId: ThemeId = isThemeId(settings?.themeId) ? settings!.themeId : "lagoon";
  const wsTheme = isThemeId(workspace?.themeId) ? (workspace!.themeId as ThemeId) : null;
  const forcedContrast = moreContrast && (settings?.autoContrast ?? true);
  const themeId: ThemeId = forcedContrast ? "contrast" : wsTheme ?? baseThemeId;
  const overrideReason: Ctx["overrideReason"] = forcedContrast && baseThemeId !== "contrast" ? "contrast" : wsTheme && wsTheme !== baseThemeId ? "workspace" : null;
  const seed = settings?.themeSeed ?? 268;
  const theme = useMemo(() => getTheme(themeId, seed), [themeId, seed]);
  const matchIcon = settings?.matchIcon ?? true;
  const iconPalette = matchIcon ? theme.icon : BRAND_ICON;

  // Theme tokens -> :root. Cross-fade when the look changes (not on first paint).
  const applied = useRef<string | null>(null);
  useEffect(() => {
    // Signed out, or settings still loading: leave the look main.tsx restored from the cache. Applying the defaults here would flash lagoon and overwrite that cache.
    if (!settings) return;
    const vars = themeCssVars(theme, mode, accentOverride(settings?.accent, isDark));
    const key = `${theme.id}:${seed}:${mode}:${settings?.accent}`;
    const apply = () => {
      const root = document.documentElement;
      for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
      root.classList.toggle("dark", isDark);
      root.dataset.theme = theme.id;
      root.style.colorScheme = mode;
      saveLastAppearance({ vars, dark: isDark, themeId: theme.id }); // signed-out pages (sign-in, reset) put this back
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme[mode].bg);
    };
    const first = applied.current === null;
    if (applied.current === key) return;
    applied.current = key;
    const vt = (document as Document & { startViewTransition?: (cb: () => void) => unknown }).startViewTransition;
    if (!first && vt && !reduceMotion()) vt.call(document, apply);
    else apply();
  }, [theme, mode, isDark, seed, settings?.accent, !!settings]);

  // Fonts the theme needs that index.css does not preload.
  useEffect(() => {
    if (theme.hero === "jakarta" || theme.display === "jakarta") loadFont("Plus Jakarta Sans");
  }, [theme.hero, theme.display]);

  // Browser tab icon follows the theme.
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) return;
    link.href = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(appIconSvg(iconPalette, { markScale: 0.66 }))}`;
  }, [iconPalette]);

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
    const f = settings?.fontFamily;
    if (f) {
      loadFont(f);
      document.documentElement.style.setProperty("--app-font-sans", `'${f}', 'Geist', system-ui, sans-serif`);
    } else document.documentElement.style.removeProperty("--app-font-sans");
  }, [settings?.fontFamily]);

  const value = useMemo(
    () => ({ settings, isDark, mode, theme, baseThemeId, overrideReason, iconPalette }),
    [settings, isDark, mode, theme, baseThemeId, overrideReason, iconPalette],
  );
  return <AppearanceCtx.Provider value={value}>{children}</AppearanceCtx.Provider>;
}

/** Optimistic settings save shared by Settings, the quick theme switcher and Spotlight. */
export function useSaveSettings() {
  const qc = useQueryClient();
  const update = useUpdateSettings();
  const mutRef = useRef(update.mutate);
  mutRef.current = update.mutate;
  return useCallback((patch: SettingsUpdate, opts: { onSuccess?: (s: Settings) => void } = {}) => {
    const prev = qc.getQueryData<Settings>(getGetSettingsQueryKey());
    qc.setQueryData(getGetSettingsQueryKey(), (o: Settings | undefined) => (o ? ({ ...o, ...patch } as Settings) : o));
    mutRef.current({ data: patch }, {
      onSuccess: (n) => { qc.setQueryData(getGetSettingsQueryKey(), n); opts.onSuccess?.(n); },
      onError: (e) => { qc.setQueryData(getGetSettingsQueryKey(), prev); toast.error(errMessage(e, "Couldn't save that setting")); },
    });
  }, [qc]);
}

export function BackgroundLayer() {
  const { settings, isDark, theme, mode } = useAppearance();
  // A workspace can carry its own wallpaper; otherwise the global one, otherwise the theme's own wash.
  const { active } = useWorkspaces(!!settings);
  const value = (isDark ? active?.backgroundDark : active?.backgroundLight) ?? (isDark ? settings?.backgroundDark : settings?.backgroundLight);
  const picked = backgroundCss(value);
  const css = picked ?? theme[mode].wash;
  const opacity = settings?.backgroundOpacity ?? 0.85;
  // Plain (the theme's own wash) is so pale in light mode that opacity alone hides the slider; a chosen wallpaper is left as it is.
  // Not before settings arrive: the 0.85 fallback would flash a strong tint on every load.
  const sat = picked || !settings ? 1 : washSaturation(opacity, isDark);
  const filter = sat === 1 ? undefined : `saturate(${sat})`;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      {css && <div className="drift absolute -inset-[6%] transition-[opacity,filter] duration-700" style={{ background: css, opacity, filter }} />}
    </div>
  );
}

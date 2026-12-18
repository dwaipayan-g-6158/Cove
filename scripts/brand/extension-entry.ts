/*
 * Entry for extension/lib/cove-ui.js (bundled by scripts/brand/build-brand.mjs).
 * Gives the browser extension the same themes, icon and text-free tile pictures as the web app.
 */
import { appIconSvg, getTheme, mix, type Mode } from "../../artifacts/cove/src/lib/themes";
import { minimalThumbUri } from "../../artifacts/cove/src/lib/thumbs";

export { minimalThumbUri };

type S = { themeId?: string; themeSeed?: number; themeMode?: string; matchIcon?: boolean; thumbStyle?: string; themeSchedule?: boolean; darkStart?: string; darkEnd?: string } | null | undefined;

const toMin = (t = "00:00") => { const [h, m] = t.split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); };

export function isDarkFor(s: S): boolean {
  if (s?.themeMode === "dark") return true;
  if (s?.themeMode === "light") return false;
  if (s?.themeSchedule && s.darkStart && s.darkEnd) {
    const d = new Date(), n = d.getHours() * 60 + d.getMinutes(), a = toMin(s.darkStart), b = toMin(s.darkEnd);
    return a < b ? n >= a && n < b : n >= a || n < b;
  }
  return matchMedia("(prefers-color-scheme: dark)").matches;
}

/**
 * Writes the extension's CSS variables for the user's theme. Returns the resolved mode.
 * `onPhoto`: the page sits on a dark picture or colour, where a light theme's cards turn dark (newtab.css).
 * Its accent then comes from the theme's dark palette, or a near-black one (Paper) disappears into the card.
 */
export function applyTheme(s: S, root: HTMLElement = document.documentElement, opts: { onPhoto?: boolean } = {}): Mode {
  const dark = isDarkFor(s);
  const mode: Mode = dark ? "dark" : "light";
  const t = getTheme(s?.themeId ?? "lagoon", s?.themeSeed ?? 268);
  const p = t[mode];
  const accent = opts.onPhoto && !dark ? t.dark : p;
  const hc = t.id === "contrast";
  const set = (k: string, v: string) => root.style.setProperty(k, v);
  set("--bg", p.wash);
  set("--page", p.bg);
  set("--ink", p.text);
  set("--ink-2", p.text2);
  set("--muted", p.muted);
  set("--line", mix(p.bg, p.text, hc ? 0.6 : dark ? 0.14 : 0.12));
  set("--glass", hc ? p.surface : `color-mix(in srgb, ${p.surface} ${dark ? 60 : 66}%, transparent)`);
  set("--glass-strong", hc ? p.surface : `color-mix(in srgb, ${p.surface} ${dark ? 90 : 92}%, transparent)`);
  set("--tile", p.surface2);
  set("--surface", p.surface);
  set("--primary", accent.primary);
  set("--primary-ink", accent.onPrimary);
  set("--primary-soft", `color-mix(in srgb, ${accent.primary} 13%, transparent)`);
  set("--radius", `${t.radius}px`);
  root.classList.toggle("dark", dark);
  root.dataset.theme = t.id;
  root.style.colorScheme = mode;
  return mode;
}

/** The app icon for the theme as a data: URI (or the brand icon when matchIcon is off). */
export function iconUri(s: S): string {
  const t = getTheme(s?.themeId ?? "lagoon", s?.themeSeed ?? 268);
  const palette = s?.matchIcon === false ? getTheme("lagoon").icon : t.icon;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(appIconSvg(palette))}`;
}

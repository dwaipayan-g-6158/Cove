/*
 * Site colours for the minimal tile pictures.
 *
 * Everything here treats its input as untrusted text from a website. Values are parsed into
 * numbers and only ever leave as a plain "#rrggbb" string, so nothing a site writes ends up in
 * the drawn SVG.
 */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface ThemeColorEntry {
  content: string;
  media: string | null;
}

/** What a page tells us about its colours (from its HTML and, when screenshotted, its rendering). */
export interface PageStyleInput {
  themeColors?: ThemeColorEntry[] | null;
  colorScheme?: string | null;
  /** Background colours sampled from the rendered page (computed CSS values). */
  background?: string[] | null;
  /**
   * Backgrounds sampled again with the browser forced to light and to dark mode. When the two
   * differ the site follows the viewer's theme, so it isn't "a dark site" or "a light site".
   */
  schemeBackgrounds?: { light: string[]; dark: string[] } | null;
}

export interface SiteStyle {
  /** A chromatic colour to draw the site in, as #rrggbb, or null when the site gave none. */
  color: string | null;
  /** Whether the page itself is dark, or null when unknown or adaptive. */
  dark: boolean | null;
  /** The page switches between light and dark with the viewer's theme; any stored "dark" is stale. */
  adaptive: boolean;
}

const NAMED: Record<string, [number, number, number]> = {
  black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], green: [0, 128, 0], blue: [0, 0, 255],
  yellow: [255, 255, 0], orange: [255, 165, 0], purple: [128, 0, 128], gray: [128, 128, 128], grey: [128, 128, 128],
  silver: [192, 192, 192], maroon: [128, 0, 0], olive: [128, 128, 0], lime: [0, 255, 0], aqua: [0, 255, 255],
  cyan: [0, 255, 255], teal: [0, 128, 128], navy: [0, 0, 128], fuchsia: [255, 0, 255], magenta: [255, 0, 255],
  pink: [255, 192, 203], brown: [165, 42, 42], indigo: [75, 0, 130], violet: [238, 130, 238], gold: [255, 215, 0],
  crimson: [220, 20, 60], coral: [255, 127, 80], tomato: [255, 99, 71], salmon: [250, 128, 114], tan: [210, 180, 140],
  beige: [245, 245, 220], ivory: [255, 255, 240], whitesmoke: [245, 245, 245], gainsboro: [220, 220, 220],
  darkgray: [169, 169, 169], darkgrey: [169, 169, 169], lightgray: [211, 211, 211], lightgrey: [211, 211, 211],
  dimgray: [105, 105, 105], dimgrey: [105, 105, 105], darkblue: [0, 0, 139], darkred: [139, 0, 0], darkgreen: [0, 100, 0],
  royalblue: [65, 105, 225], dodgerblue: [30, 144, 255], steelblue: [70, 130, 180], slategray: [112, 128, 144],
  midnightblue: [25, 25, 112], rebeccapurple: [102, 51, 153], hotpink: [255, 105, 180], seagreen: [46, 139, 87],
  forestgreen: [34, 139, 34], skyblue: [135, 206, 235], turquoise: [64, 224, 208], chocolate: [210, 105, 30],
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function parseNumber(s: string): number | null {
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function channel(s: string): number | null {
  if (s.endsWith("%")) {
    const n = parseNumber(s.slice(0, -1));
    return n === null ? null : clamp(Math.round(n * 2.55), 0, 255);
  }
  const n = parseNumber(s);
  return n === null ? null : clamp(Math.round(n), 0, 255);
}

function alpha(s: string | undefined): number | null {
  if (s === undefined) return 1;
  if (s.endsWith("%")) {
    const n = parseNumber(s.slice(0, -1));
    return n === null ? null : clamp(n / 100, 0, 1);
  }
  const n = parseNumber(s);
  return n === null ? null : clamp(n, 0, 1);
}

function hue(s: string): number | null {
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+))(deg|turn|rad|grad)?$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2] ?? "deg";
  const deg = unit === "turn" ? n * 360 : unit === "rad" ? (n * 180) / Math.PI : unit === "grad" ? n * 0.9 : n;
  return ((deg % 360) + 360) % 360;
}

function percent(s: string): number | null {
  const n = parseNumber(s.endsWith("%") ? s.slice(0, -1) : s);
  return n === null ? null : clamp(n / 100, 0, 1);
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

/** Parse a CSS colour (hex, rgb[a](), hsl[a](), common names). Returns null for anything else. */
export function parseCssColor(input: string | null | undefined): Rgba | null {
  if (typeof input !== "string") return null;
  const s = input.trim().toLowerCase();
  if (!s || s.length > 64) return null;
  if (s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };

  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (hex) {
    let h = hex[1]!;
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? Math.round((n(6) / 255) * 1000) / 1000 : 1 };
  }

  const fn = /^(rgba?|hsla?)\(([^()]*)\)$/.exec(s);
  if (fn) {
    const parts = fn[2]!.split(/[\s,/]+/).filter(Boolean);
    if (parts.length !== 3 && parts.length !== 4) return null;
    const a = alpha(parts[3]);
    if (a === null) return null;
    if (fn[1]!.startsWith("rgb")) {
      const [r, g, b] = parts.slice(0, 3).map(channel);
      if (r == null || g == null || b == null) return null;
      return { r, g, b, a };
    }
    const h = hue(parts[0]!);
    const sat = percent(parts[1]!);
    const lig = percent(parts[2]!);
    if (h === null || sat === null || lig === null) return null;
    const [r, g, b] = hslToRgb(h, sat, lig);
    return { r, g, b, a };
  }

  const named = NAMED[s];
  return named ? { r: named[0], g: named[1], b: named[2], a: 1 } : null;
}

export function toHex(c: { r: number; g: number; b: number }): string {
  return `#${[c.r, c.g, c.b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("")}`;
}

/** Accept only a plain #rrggbb value (used when reading stored or restored data). */
export function normalizeHex(v: unknown): string | null {
  return typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null;
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(c: { r: number; g: number; b: number }): number {
  const lin = (v: number) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

function hslOf(c: { r: number; g: number; b: number }): { s: number; l: number } {
  const r = c.r / 255, g = c.g / 255, b = c.b / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return { s, l };
}

/** A colour with a real hue (not white, black or grey), worth drawing a tile in. */
export function isChromatic(c: { r: number; g: number; b: number }): boolean {
  const { s, l } = hslOf(c);
  return s >= 0.2 && l >= 0.1 && l <= 0.9;
}

/** Below this luminance a page counts as dark (about mid-grey). */
const DARK_LUMINANCE = 0.18;

/** The page's declared theme-color: the one without a media query first, then the light-mode one. */
export function pickThemeColor(entries: ThemeColorEntry[] | null | undefined): Rgba | null {
  if (!Array.isArray(entries)) return null;
  const usable = entries
    .slice(0, 8)
    .map((e) => ({ media: typeof e?.media === "string" ? e.media.toLowerCase() : "", color: parseCssColor(e?.content) }))
    .filter((e): e is { media: string; color: Rgba } => !!e.color && e.color.a >= 0.5);
  const pick = usable.find((e) => !e.media.trim()) ?? usable.find((e) => e.media.includes("light")) ?? usable[0];
  return pick?.color ?? null;
}

/** The most common opaque colour among the sampled backgrounds. */
export function dominantColor(samples: string[] | null | undefined): Rgba | null {
  if (!Array.isArray(samples)) return null;
  const counts = new Map<string, { n: number; c: Rgba }>();
  for (const raw of samples.slice(0, 16)) {
    const c = parseCssColor(raw);
    if (!c || c.a < 0.5) continue;
    const k = toHex(c);
    const hit = counts.get(k);
    if (hit) hit.n++;
    else counts.set(k, { n: 1, c });
  }
  let best: { n: number; c: Rgba } | null = null;
  for (const v of counts.values()) if (!best || v.n > best.n) best = v;
  return best?.c ?? null;
}

function declaresOnlyDark(colorScheme: string | null | undefined): boolean {
  if (typeof colorScheme !== "string") return false;
  const s = colorScheme.toLowerCase();
  return /\bdark\b/.test(s) && !/\blight\b/.test(s);
}

/** The page's own markup says it has both a light and a dark look. */
function declaresBothSchemes(input: PageStyleInput | null | undefined): boolean {
  const s = typeof input?.colorScheme === "string" ? input.colorScheme.toLowerCase() : "";
  if (/\bdark\b/.test(s) && /\blight\b/.test(s)) return true;
  const media = Array.isArray(input?.themeColors)
    ? input.themeColors.slice(0, 8).map((e) => (typeof e?.media === "string" ? e.media.toLowerCase() : ""))
    : [];
  return media.some((m) => /prefers-color-scheme:\s*dark/.test(m)) && media.some((m) => /prefers-color-scheme:\s*light/.test(m));
}

/**
 * Whether the rendered page looked dark in forced dark mode and light in forced light mode.
 * null when we didn't get both samples.
 */
export function followsViewerTheme(s: PageStyleInput["schemeBackgrounds"]): boolean | null {
  if (!s || !Array.isArray(s.light) || !Array.isArray(s.dark)) return null;
  const light = dominantColor(s.light);
  const dark = dominantColor(s.dark);
  if (!light || !dark) return null;
  return luminance(light) < DARK_LUMINANCE !== luminance(dark) < DARK_LUMINANCE;
}

/**
 * Work out the colour and lightness to draw a site in:
 * colour = the declared theme-color if it has a real hue, else the rendered background if it has
 * one. White, black or grey values never become the colour; they only say light or dark.
 * dark = the rendered background when known, else a dark-only color-scheme, else a neutral theme-color.
 * Sites that switch with the viewer's theme are `adaptive` (dark = null): their tile follows the app.
 */
export function deriveSiteStyle(input: PageStyleInput | null | undefined): SiteStyle {
  const theme = pickThemeColor(input?.themeColors);
  const bg = dominantColor(input?.background);
  const color = theme && isChromatic(theme) ? toHex(theme) : bg && isChromatic(bg) ? toHex(bg) : null;
  const switches = followsViewerTheme(input?.schemeBackgrounds);
  if (switches === true || (switches === null && declaresBothSchemes(input))) return { color, dark: null, adaptive: true };
  let dark: boolean | null = null;
  if (bg) dark = luminance(bg) < DARK_LUMINANCE;
  else if (declaresOnlyDark(input?.colorScheme)) dark = true;
  else if (theme && !isChromatic(theme)) dark = luminance(theme) < DARK_LUMINANCE;
  return { color, dark, adaptive: false };
}

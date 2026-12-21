/*
 * Cove 2.0 themes: the single source of truth for every surface.
 * Pure TypeScript (no DOM / React) so `scripts/src/build-brand.ts` can import it to
 * regenerate the extension theme file and the brand SVGs.
 */

export type ThemeId = "lagoon" | "paper" | "graphite" | "bloom" | "aurora" | "sakura" | "grove" | "contrast" | "custom";
export type Mode = "light" | "dark";
export type FontRole = "serif" | "grotesk" | "sans" | "jakarta";

/** Colours for one mode. Everything else (borders, hovers, glass) is derived. */
export type Palette = {
  bg: string;
  surface: string;
  surface2: string;
  text: string;
  text2: string;
  muted: string;
  primary: string;
  onPrimary: string;
  accent: string;
  /** Ambient wallpaper behind the app (CSS background). */
  wash: string;
};

export type IconPalette = { from: string; to: string; mark: string; pearl: string };

export type Theme = {
  id: ThemeId;
  name: string;
  tagline: string;
  /** Greeting and page titles. */
  hero: FontRole;
  /** The highlighted word in titles is italic. */
  heroItalic: boolean;
  /** Section headings and dialog titles. */
  display: Exclude<FontRole, "serif">;
  /** Tile corner radius in px; UI radius is derived from it. */
  radius: number;
  light: Palette;
  dark: Palette;
  icon: IconPalette;
};

export const FONT_STACKS: Record<FontRole, string> = {
  serif: "'Instrument Serif', 'Source Serif 4', Georgia, serif",
  grotesk: "'Bricolage Grotesque', 'Geist', system-ui, sans-serif",
  sans: "'Geist', 'Inter', system-ui, sans-serif",
  jakarta: "'Plus Jakarta Sans', 'Geist', system-ui, sans-serif",
};

/**
 * Saturation applied to a theme's own wash (the Plain wallpaper). The wash is a very pale tint, so fading
 * it with opacity alone barely shows; raising its colour with the Wallpaper strength slider makes the slider
 * visible. Dark washes are already saturated glows, so they are left as they are. Flat washes (Graphite,
 * High Contrast) have no colour to raise and stay flat.
 */
export const washSaturation = (strength: number, dark = false) => (dark ? 1 : 1 + 2.5 * Math.min(1, Math.max(0, strength)));

export const BRAND_ICON: IconPalette = { from: "#1E8F93", to: "#0B4A5A", mark: "#FFFFFF", pearl: "#FFB088" };

export const THEMES: Theme[] = [
  {
    id: "lagoon", name: "Lagoon", tagline: "The original Cove. Calm teal, apricot sun.", hero: "serif", heroItalic: true, display: "grotesk", radius: 18,
    light: { bg: "#F2F6F6", surface: "#FFFFFF", surface2: "#E9F1F1", text: "#0D2930", text2: "#36545B", muted: "#526B70", primary: "#126E76", onPrimary: "#FFFFFF", accent: "#E5764A", wash: "radial-gradient(900px 520px at 8% -8%, #FAD9C3 0%, transparent 62%), radial-gradient(900px 640px at 100% 0%, #C9ECEA 0%, transparent 60%), linear-gradient(180deg, #F7F5F0, #EEF4F4)" },
    dark: { bg: "#071318", surface: "#0E1E24", surface2: "#14282F", text: "#E2F0F0", text2: "#A7C1C3", muted: "#7E979B", primary: "#5CD2C9", onPrimary: "#032120", accent: "#FF9C6E", wash: "radial-gradient(900px 600px at 85% -10%, rgba(32,150,150,.32) 0%, transparent 60%), radial-gradient(800px 700px at 0% 110%, rgba(30,80,140,.28) 0%, transparent 60%), linear-gradient(180deg, #081519, #060F13)" },
    icon: BRAND_ICON,
  },
  {
    id: "paper", name: "Paper", tagline: "Editorial and warm. Ink on cream.", hero: "serif", heroItalic: false, display: "grotesk", radius: 12,
    light: { bg: "#F5F1E8", surface: "#FFFDF8", surface2: "#EEE8DB", text: "#1F1B16", text2: "#4A4238", muted: "#665C4E", primary: "#1F1B16", onPrimary: "#FFFDF8", accent: "#C2410C", wash: "radial-gradient(1000px 600px at 50% -20%, #FBF3E2 0%, transparent 70%), linear-gradient(180deg, #F6F2E9, #F1ECE1)" },
    dark: { bg: "#161411", surface: "#201D19", surface2: "#2A2620", text: "#EFE8DC", text2: "#C8BEAE", muted: "#978D7E", primary: "#EFE8DC", onPrimary: "#161411", accent: "#F4A261", wash: "radial-gradient(900px 600px at 50% -20%, rgba(120,90,50,.22) 0%, transparent 65%), linear-gradient(180deg, #181612, #121110)" },
    icon: { from: "#FBF6EC", to: "#E9E0CF", mark: "#1F1B16", pearl: "#C2410C" },
  },
  {
    id: "graphite", name: "Graphite", tagline: "Pro-grade neutral. Lets your links lead.", hero: "sans", heroItalic: false, display: "sans", radius: 14,
    light: { bg: "#F5F5F7", surface: "#FFFFFF", surface2: "#ECECEF", text: "#1D1D1F", text2: "#424245", muted: "#616166", primary: "#0A66E8", onPrimary: "#FFFFFF", accent: "#E08600", wash: "linear-gradient(180deg, #F7F7F9, #EFEFF2)" },
    dark: { bg: "#0B0B0C", surface: "#161618", surface2: "#1F1F22", text: "#F5F5F7", text2: "#C7C7CC", muted: "#8E8E93", primary: "#3B8BFF", onPrimary: "#FFFFFF", accent: "#FFB340", wash: "radial-gradient(1000px 600px at 50% -20%, rgba(255,255,255,.06) 0%, transparent 70%), linear-gradient(180deg, #0E0E10, #09090A)" },
    icon: { from: "#3A3A3E", to: "#151517", mark: "#F5F5F7", pearl: "#3B8BFF" },
  },
  {
    id: "bloom", name: "Bloom", tagline: "Material You colour, soft and round.", hero: "jakarta", heroItalic: false, display: "jakarta", radius: 26,
    light: { bg: "#FDF7FF", surface: "#FFFFFF", surface2: "#F3EDF7", text: "#1D1B20", text2: "#49454F", muted: "#6F6A75", primary: "#6750A4", onPrimary: "#FFFFFF", accent: "#7D5260", wash: "radial-gradient(900px 600px at 0% 0%, #EADDFF 0%, transparent 60%), radial-gradient(800px 600px at 100% 100%, #FFD8E4 0%, transparent 60%), linear-gradient(180deg, #FEF7FF, #F7F0FA)" },
    dark: { bg: "#141218", surface: "#1D1B20", surface2: "#2B2930", text: "#E6E0E9", text2: "#CAC4D0", muted: "#968F9E", primary: "#D0BCFF", onPrimary: "#381E72", accent: "#EFB8C8", wash: "radial-gradient(900px 600px at 0% 0%, rgba(103,80,164,.35) 0%, transparent 60%), radial-gradient(800px 600px at 100% 100%, rgba(125,82,96,.3) 0%, transparent 60%), linear-gradient(180deg, #16141A, #121015)" },
    icon: { from: "#6750A4", to: "#2B2930", mark: "#FFFFFF", pearl: "#EFB8C8" },
  },
  {
    id: "aurora", name: "Aurora", tagline: "Polar night with a living glow.", hero: "grotesk", heroItalic: false, display: "grotesk", radius: 20,
    light: { bg: "#F4F3FB", surface: "#FFFFFF", surface2: "#ECEBF7", text: "#16153A", text2: "#43426B", muted: "#5E5D84", primary: "#5B4FE0", onPrimary: "#FFFFFF", accent: "#0E9F8A", wash: "radial-gradient(900px 600px at 10% -10%, #D9D4FF 0%, transparent 60%), radial-gradient(800px 600px at 100% 20%, #C7F5EA 0%, transparent 60%), linear-gradient(180deg, #F6F5FC, #EFEFF8)" },
    dark: { bg: "#07071A", surface: "#11112A", surface2: "#1A1A3A", text: "#ECEBFF", text2: "#B9B7E0", muted: "#8987B8", primary: "#8B80FF", onPrimary: "#0A0830", accent: "#3FE0C0", wash: "radial-gradient(700px 420px at 25% -5%, rgba(63,224,192,.30) 0%, transparent 60%), radial-gradient(800px 600px at 90% 10%, rgba(139,128,255,.34) 0%, transparent 60%), radial-gradient(700px 500px at 60% 120%, rgba(255,80,160,.16) 0%, transparent 60%), linear-gradient(180deg, #08081E, #050514)" },
    icon: { from: "#5B4FE0", to: "#1A1A3A", mark: "#FFFFFF", pearl: "#3FE0C0" },
  },
  {
    id: "sakura", name: "Sakura", tagline: "Soft blossom pink, a little moss.", hero: "serif", heroItalic: true, display: "grotesk", radius: 20,
    light: { bg: "#FBF4F4", surface: "#FFFCFC", surface2: "#F5E8E9", text: "#2A1B1E", text2: "#5C4247", muted: "#715A5F", primary: "#B83D63", onPrimary: "#FFFFFF", accent: "#4F8560", wash: "radial-gradient(900px 600px at 0% -10%, #FBD9E2 0%, transparent 60%), radial-gradient(800px 600px at 100% 100%, #E3EFDF 0%, transparent 60%), linear-gradient(180deg, #FCF6F5, #F8EFEF)" },
    dark: { bg: "#170F12", surface: "#21171A", surface2: "#2C1F23", text: "#F6E9EC", text2: "#D3BCC2", muted: "#A28B91", primary: "#F08FAE", onPrimary: "#3A0E1C", accent: "#9CCBA6", wash: "radial-gradient(900px 600px at 0% -10%, rgba(194,69,107,.28) 0%, transparent 60%), radial-gradient(800px 600px at 100% 110%, rgba(95,148,112,.2) 0%, transparent 60%), linear-gradient(180deg, #191013, #130C0F)" },
    icon: { from: "#C2456B", to: "#2C1F23", mark: "#FFFFFF", pearl: "#9CCBA6" },
  },
  {
    id: "grove", name: "Grove", tagline: "Kelp forest greens and honey light.", hero: "grotesk", heroItalic: false, display: "grotesk", radius: 16,
    light: { bg: "#F2F5EF", surface: "#FDFEFB", surface2: "#E6ECE0", text: "#18251B", text2: "#3F5142", muted: "#54665A", primary: "#2F6B3F", onPrimary: "#FFFFFF", accent: "#A8740F", wash: "radial-gradient(900px 600px at 100% -10%, #DCEBCF 0%, transparent 60%), radial-gradient(800px 600px at 0% 100%, #F6E6C0 0%, transparent 60%), linear-gradient(180deg, #F4F6F0, #EDF1E8)" },
    dark: { bg: "#0B120D", surface: "#141D16", surface2: "#1C281F", text: "#E4EEE4", text2: "#B6C8B8", muted: "#849987", primary: "#7FCB8F", onPrimary: "#0B2412", accent: "#E8C15E", wash: "radial-gradient(900px 600px at 100% -10%, rgba(80,160,100,.25) 0%, transparent 60%), radial-gradient(800px 600px at 0% 110%, rgba(232,193,94,.14) 0%, transparent 60%), linear-gradient(180deg, #0C140E, #090F0B)" },
    icon: { from: "#2F6B3F", to: "#1C281F", mark: "#FFFFFF", pearl: "#E8C15E" },
  },
  {
    id: "contrast", name: "High Contrast", tagline: "Maximum legibility. AAA text.", hero: "sans", heroItalic: false, display: "sans", radius: 12,
    light: { bg: "#FFFFFF", surface: "#FFFFFF", surface2: "#EFEFEF", text: "#000000", text2: "#111111", muted: "#333333", primary: "#0037A8", onPrimary: "#FFFFFF", accent: "#A30019", wash: "linear-gradient(#FFFFFF, #FFFFFF)" },
    dark: { bg: "#000000", surface: "#000000", surface2: "#1A1A1A", text: "#FFFFFF", text2: "#F2F2F2", muted: "#D0D0D0", primary: "#8AB8FF", onPrimary: "#000000", accent: "#FFB4AB", wash: "linear-gradient(#000000, #000000)" },
    icon: { from: "#000000", to: "#000000", mark: "#FFFFFF", pearl: "#FFFFFF" },
  },
];

export const THEME_IDS = [...THEMES.map((t) => t.id), "custom"] as ThemeId[];

/* ---------------------------------------------------------------- colour maths */

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toHex = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0");
function rgbToHex([r, g, b]: RGB): string {
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

/** Linear mix: t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
}

export function hslToHex(h: number, s: number, l: number): string {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbToHex([f(0) * 255, f(8) * 255, f(4) * 255]);
}

/** "#126E76" -> "184 73% 27%" (the format the shadcn tokens in index.css use). */
export function hexToHslTriplet(hex: string): string {
  const [r8, g8, b8] = hexToRgb(hex);
  const r = r8 / 255, g = g8 / 255, b = b8 / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return `${Math.round(h)} ${Math.round(s * 1000) / 10}% ${Math.round(l * 1000) / 10}%`;
}

export function luminance(hex: string): number {
  const c = hexToRgb(hex).map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

/* ---------------------------------------------------------------- lookup */

export const isThemeId = (v: unknown): v is ThemeId => typeof v === "string" && (THEME_IDS as string[]).includes(v);

/** Material-style dynamic theme generated from one seed hue (the Custom theme). */
export function themeFromSeed(hue: number): Theme {
  const h = ((Math.round(hue) % 360) + 360) % 360;
  const a = (h + 150) % 360;
  const c = (s: number, l: number, hh = h) => hslToHex(hh, s, l);
  return {
    id: "custom", name: "Custom", tagline: "Generated from your colour", hero: "sans", heroItalic: false, display: "sans", radius: 20,
    light: {
      bg: c(30, 96.5), surface: c(40, 99.5), surface2: c(24, 92), text: c(35, 11), text2: c(16, 30), muted: c(10, 42),
      primary: c(58, 38), onPrimary: "#FFFFFF", accent: c(62, 38, a),
      wash: `radial-gradient(900px 600px at 0% -10%, hsl(${h} 70% 88%) 0%, transparent 60%), radial-gradient(800px 600px at 100% 100%, hsl(${a} 60% 90%) 0%, transparent 60%), linear-gradient(180deg, hsl(${h} 30% 97%), hsl(${h} 25% 94%))`,
    },
    dark: {
      bg: c(30, 7), surface: c(24, 11), surface2: c(20, 15), text: c(30, 92), text2: c(14, 74), muted: c(10, 58),
      primary: c(70, 74), onPrimary: c(60, 14), accent: c(60, 70, a),
      wash: `radial-gradient(900px 600px at 0% -10%, hsl(${h} 60% 30% / .45) 0%, transparent 60%), radial-gradient(800px 600px at 100% 110%, hsl(${a} 50% 30% / .3) 0%, transparent 60%), linear-gradient(180deg, hsl(${h} 30% 8%), hsl(${h} 30% 6%))`,
    },
    icon: { from: c(58, 40), to: c(20, 15), mark: "#FFFFFF", pearl: c(60, 70, a) },
  };
}

export function getTheme(id: string | null | undefined, seed = 268): Theme {
  if (id === "custom") return themeFromSeed(seed);
  return THEMES.find((t) => t.id === id) ?? THEMES[0]!;
}

/* ---------------------------------------------------------------- CSS variables */

/** Optional primary override (legacy accent setting) as HSL triplets per mode. */
export type PrimaryOverride = { color: string; foreground: string } | null;

/** Every CSS variable the web app reads, for one theme + mode. */
export function themeCssVars(t: Theme, mode: Mode, override: PrimaryOverride = null): Record<string, string> {
  const p = t[mode];
  const dark = mode === "dark";
  const hc = t.id === "contrast";
  const T = hexToHslTriplet;
  const lineT = hc ? 0.62 : dark ? 0.13 : 0.11;
  const border = mix(p.bg, p.text, lineT);
  const hover = mix(p.surface2, p.primary, dark ? 0.1 : 0.07);
  const primary = override?.color ?? T(p.primary);
  const onPrimary = override?.foreground ?? T(p.onPrimary);
  const accentFont = t.hero === "serif" ? FONT_STACKS.serif : FONT_STACKS[t.hero];
  return {
    "--background": T(p.bg),
    "--foreground": T(p.text),
    "--border": T(border),
    "--input": T(border),
    "--card": T(p.surface),
    "--card-foreground": T(p.text),
    "--card-border": T(mix(p.surface, p.text, lineT * 0.9)),
    "--popover": T(p.surface),
    "--popover-foreground": T(p.text),
    "--popover-border": T(border),
    "--primary": primary,
    "--primary-foreground": onPrimary,
    "--ring": primary,
    "--secondary": T(p.surface2),
    "--secondary-foreground": T(p.text),
    "--muted": T(p.surface2),
    "--muted-foreground": T(p.muted),
    "--accent": T(hover),
    "--accent-foreground": T(p.text),
    "--sidebar": T(mix(p.bg, p.surface, dark ? 0.35 : 0.5)),
    "--sidebar-foreground": T(p.text2),
    "--sidebar-border": T(border),
    "--sidebar-primary": primary,
    "--sidebar-primary-foreground": onPrimary,
    "--sidebar-accent": T(hover),
    "--sidebar-accent-foreground": T(p.text),
    "--sidebar-ring": primary,
    "--shell": T(p.surface),
    "--sand": T(mix(p.bg, p.accent, 0.12)),
    "--dawn": T(p.accent),
    "--chart-1": primary,
    "--chart-2": T(p.accent),
    "--text-2": T(p.text2),
    "--glass": `${T(p.surface)} / ${hc ? 1 : dark ? 0.58 : 0.62}`,
    "--glass-strong": `${T(p.surface)} / ${hc ? 1 : dark ? 0.88 : 0.86}`,
    "--glass-edge": dark ? `${T(p.text)} / 0.07` : "0 0% 100% / 0.7",
    "--radius": `${Math.round(t.radius * 0.72)}px`,
    "--tile-radius": `${t.radius}px`,
    "--app-font-display": FONT_STACKS[t.display],
    "--app-font-hero": FONT_STACKS[t.hero],
    "--app-font-accent": accentFont,
    "--hero-weight": t.hero === "serif" ? "400" : "680",
    "--hero-tracking": t.hero === "serif" ? "-0.02em" : "-0.04em",
    "--hero-scale": t.hero === "serif" ? "1.18" : "1",
    "--hero-em-style": t.heroItalic ? "italic" : "normal",
  };
}

/* ---------------------------------------------------------------- the Haven mark */

/** Haven: a sheltering arc (the cove) holding a pearl (the thing you saved). 100x100 box. */
export function havenMarkSvg(mark: string, pearl: string): string {
  return `<path d="M71.2 31.4A28 28 0 1 0 71.2 68.6" fill="none" stroke="${mark}" stroke-width="14.5" stroke-linecap="round"/><circle cx="55" cy="50" r="9.5" fill="${pearl}"/>`;
}

export const SQUIRCLE_PATH = "M50 0C9.8 0 0 9.8 0 50s9.8 50 50 50 50-9.8 50-50S90.2 0 50 0Z";

/** Full app icon (squircle + gradient + mark) as a standalone SVG document. `bleed` fills the whole square with no squircle, for icons the OS masks itself (iOS home screen, Android maskable). */
export function appIconSvg(p: IconPalette = BRAND_ICON, opts: { markScale?: number; size?: number; bleed?: boolean } = {}): string {
  const s = opts.markScale ?? 0.62;
  const off = (100 - s * 100) / 2;
  const size = opts.size ? ` width="${opts.size}" height="${opts.size}"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"${size}><defs><linearGradient id="g" x1="15" y1="0" x2="85" y2="100" gradientUnits="userSpaceOnUse"><stop stop-color="${p.from}"/><stop offset="1" stop-color="${p.to}"/></linearGradient><linearGradient id="h" x1="50" y1="0" x2="50" y2="55" gradientUnits="userSpaceOnUse"><stop stop-color="#fff" stop-opacity=".26"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="c"><path d="${SQUIRCLE_PATH}"/></clipPath></defs><g${opts.bleed ? "" : ` clip-path="url(#c)"`}><rect width="100" height="100" fill="url(#g)"/><rect width="100" height="55" fill="url(#h)"/></g><svg x="${off}" y="${off}" width="${s * 100}" height="${s * 100}" viewBox="0 0 100 100">${havenMarkSvg(p.mark, p.pearl)}</svg></svg>`;
}

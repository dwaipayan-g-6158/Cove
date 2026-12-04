/* Cove 2.0 — shared design tokens, themes, logo system for the redesign mockups. */
import { useId, useMemo, type CSSProperties, type ReactNode } from "react";

/* ---------- Fonts (loaded once) ---------- */
if (typeof document !== "undefined" && !document.getElementById("cove2-fonts")) {
  const l = document.createElement("link");
  l.id = "cove2-fonts";
  l.rel = "stylesheet";
  l.href =
    "https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,600;12..96,700&family=Geist:wght@300..700&family=Geist+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@400..800&display=swap";
  document.head.appendChild(l);
}

/* ---------- Theme model ---------- */
export type Mode = "light" | "dark";
export type Tokens = {
  bg: string; wash: string; surface: string; surface2: string; text: string; text2: string; muted: string;
  line: string; primary: string; onPrimary: string; primarySoft: string; accent: string;
  glass: string; glassEdge: string; shadow: string;
};
export type Theme = {
  id: string; name: string; tagline: string;
  ui: string; display: string; displayItalic?: boolean; radius: number;
  light: Tokens; dark: Tokens;
};

const SANS = "'Geist', 'Inter', system-ui, sans-serif";
const SERIF = "'Instrument Serif', 'Source Serif 4', Georgia, serif";
const JAKARTA = "'Plus Jakarta Sans', 'Geist', system-ui, sans-serif";

const shadowL = (h: number) => `0 1px 2px hsl(${h} 30% 20% / .05), 0 12px 32px -12px hsl(${h} 30% 20% / .16)`;
const shadowD = "0 1px 2px rgb(0 0 0 / .4), 0 16px 40px -12px rgb(0 0 0 / .6)";

export const THEMES: Theme[] = [
  {
    id: "lagoon", name: "Lagoon", tagline: "The original Cove. Calm teal, apricot sun.", ui: SANS, display: SERIF, displayItalic: true, radius: 18,
    light: { bg: "#F2F6F6", wash: "radial-gradient(900px 520px at 8% -8%, #FAD9C3 0%, transparent 62%), radial-gradient(900px 640px at 100% 0%, #C9ECEA 0%, transparent 60%), linear-gradient(180deg,#F7F5F0,#EEF4F4)", surface: "#FFFFFF", surface2: "#E9F1F1", text: "#0D2930", text2: "#36545B", muted: "#6A8287", line: "rgba(13,41,48,.09)", primary: "#126E76", onPrimary: "#FFFFFF", primarySoft: "rgba(18,110,118,.11)", accent: "#EF8659", glass: "rgba(255,255,255,.62)", glassEdge: "rgba(255,255,255,.85)", shadow: shadowL(190) },
    dark: { bg: "#071318", wash: "radial-gradient(900px 600px at 85% -10%, rgba(32,150,150,.32) 0%, transparent 60%), radial-gradient(800px 700px at 0% 110%, rgba(30,80,140,.28) 0%, transparent 60%), linear-gradient(180deg,#081519,#060F13)", surface: "#0E1E24", surface2: "#14282F", text: "#E2F0F0", text2: "#A7C1C3", muted: "#7A9397", line: "rgba(220,245,245,.08)", primary: "#5CD2C9", onPrimary: "#032120", primarySoft: "rgba(92,210,201,.14)", accent: "#FF9C6E", glass: "rgba(14,30,36,.58)", glassEdge: "rgba(200,255,250,.07)", shadow: shadowD },
  },
  {
    id: "paper", name: "Paper", tagline: "Editorial and warm. Ink on cream.", ui: SANS, display: SERIF, displayItalic: false, radius: 12,
    light: { bg: "#F5F1E8", wash: "radial-gradient(1000px 600px at 50% -20%, #FBF3E2 0%, transparent 70%), linear-gradient(180deg,#F6F2E9,#F1ECE1)", surface: "#FFFDF8", surface2: "#EEE8DB", text: "#1F1B16", text2: "#4A4238", muted: "#8A7F70", line: "rgba(31,27,22,.10)", primary: "#1F1B16", onPrimary: "#FFFDF8", primarySoft: "rgba(31,27,22,.07)", accent: "#C2410C", glass: "rgba(255,253,248,.72)", glassEdge: "rgba(255,255,255,.9)", shadow: shadowL(35) },
    dark: { bg: "#161411", wash: "radial-gradient(900px 600px at 50% -20%, rgba(120,90,50,.22) 0%, transparent 65%), linear-gradient(180deg,#181612,#121110)", surface: "#201D19", surface2: "#2A2620", text: "#EFE8DC", text2: "#C8BEAE", muted: "#8F8576", line: "rgba(239,232,220,.09)", primary: "#EFE8DC", onPrimary: "#161411", primarySoft: "rgba(239,232,220,.08)", accent: "#F4A261", glass: "rgba(32,29,25,.7)", glassEdge: "rgba(255,240,220,.06)", shadow: shadowD },
  },
  {
    id: "graphite", name: "Graphite", tagline: "Pro-grade neutral. Lets your links lead.", ui: SANS, display: SANS, radius: 14,
    light: { bg: "#F5F5F7", wash: "linear-gradient(180deg,#F7F7F9,#EFEFF2)", surface: "#FFFFFF", surface2: "#ECECEF", text: "#1D1D1F", text2: "#424245", muted: "#86868B", line: "rgba(0,0,0,.08)", primary: "#0A66E8", onPrimary: "#FFFFFF", primarySoft: "rgba(10,102,232,.10)", accent: "#FF9F0A", glass: "rgba(255,255,255,.7)", glassEdge: "rgba(255,255,255,.9)", shadow: shadowL(220) },
    dark: { bg: "#0B0B0C", wash: "radial-gradient(1000px 600px at 50% -20%, rgba(255,255,255,.06) 0%, transparent 70%), linear-gradient(180deg,#0E0E10,#09090A)", surface: "#161618", surface2: "#1F1F22", text: "#F5F5F7", text2: "#C7C7CC", muted: "#8E8E93", line: "rgba(255,255,255,.08)", primary: "#3B8BFF", onPrimary: "#FFFFFF", primarySoft: "rgba(59,139,255,.15)", accent: "#FFB340", glass: "rgba(22,22,24,.66)", glassEdge: "rgba(255,255,255,.06)", shadow: shadowD },
  },
  {
    id: "bloom", name: "Bloom", tagline: "Material You dynamic color, tuned to a seed.", ui: JAKARTA, display: JAKARTA, radius: 26,
    light: { bg: "#FDF7FF", wash: "radial-gradient(900px 600px at 0% 0%, #EADDFF 0%, transparent 60%), radial-gradient(800px 600px at 100% 100%, #FFD8E4 0%, transparent 60%), linear-gradient(180deg,#FEF7FF,#F7F0FA)", surface: "#FFFFFF", surface2: "#F3EDF7", text: "#1D1B20", text2: "#49454F", muted: "#79747E", line: "rgba(29,27,32,.10)", primary: "#6750A4", onPrimary: "#FFFFFF", primarySoft: "#EADDFF", accent: "#7D5260", glass: "rgba(255,255,255,.66)", glassEdge: "rgba(255,255,255,.9)", shadow: shadowL(270) },
    dark: { bg: "#141218", wash: "radial-gradient(900px 600px at 0% 0%, rgba(103,80,164,.35) 0%, transparent 60%), radial-gradient(800px 600px at 100% 100%, rgba(125,82,96,.3) 0%, transparent 60%), linear-gradient(180deg,#16141A,#121015)", surface: "#1D1B20", surface2: "#2B2930", text: "#E6E0E9", text2: "#CAC4D0", muted: "#938F99", line: "rgba(230,224,233,.10)", primary: "#D0BCFF", onPrimary: "#381E72", primarySoft: "rgba(208,188,255,.16)", accent: "#EFB8C8", glass: "rgba(29,27,32,.62)", glassEdge: "rgba(255,240,255,.06)", shadow: shadowD },
  },
  {
    id: "aurora", name: "Aurora", tagline: "Polar night with a living glow.", ui: SANS, display: "'Bricolage Grotesque', 'Geist', sans-serif", radius: 20,
    light: { bg: "#F4F3FB", wash: "radial-gradient(900px 600px at 10% -10%, #D9D4FF 0%, transparent 60%), radial-gradient(800px 600px at 100% 20%, #C7F5EA 0%, transparent 60%), linear-gradient(180deg,#F6F5FC,#EFEFF8)", surface: "#FFFFFF", surface2: "#ECEBF7", text: "#16153A", text2: "#43426B", muted: "#7A799E", line: "rgba(22,21,58,.09)", primary: "#5B4FE0", onPrimary: "#FFFFFF", primarySoft: "rgba(91,79,224,.11)", accent: "#10B9A0", glass: "rgba(255,255,255,.62)", glassEdge: "rgba(255,255,255,.9)", shadow: shadowL(245) },
    dark: { bg: "#07071A", wash: "radial-gradient(700px 420px at 25% -5%, rgba(63,224,192,.30) 0%, transparent 60%), radial-gradient(800px 600px at 90% 10%, rgba(139,128,255,.34) 0%, transparent 60%), radial-gradient(700px 500px at 60% 120%, rgba(255,80,160,.16) 0%, transparent 60%), linear-gradient(180deg,#08081E,#050514)", surface: "#11112A", surface2: "#1A1A3A", text: "#ECEBFF", text2: "#B9B7E0", muted: "#8583B5", line: "rgba(236,235,255,.08)", primary: "#8B80FF", onPrimary: "#0A0830", primarySoft: "rgba(139,128,255,.17)", accent: "#3FE0C0", glass: "rgba(17,17,42,.55)", glassEdge: "rgba(220,220,255,.08)", shadow: shadowD },
  },
  {
    id: "sakura", name: "Sakura", tagline: "Soft blossom pink, a little moss.", ui: SANS, display: SERIF, displayItalic: true, radius: 20,
    light: { bg: "#FBF4F4", wash: "radial-gradient(900px 600px at 0% -10%, #FBD9E2 0%, transparent 60%), radial-gradient(800px 600px at 100% 100%, #E3EFDF 0%, transparent 60%), linear-gradient(180deg,#FCF6F5,#F8EFEF)", surface: "#FFFCFC", surface2: "#F5E8E9", text: "#2A1B1E", text2: "#5C4247", muted: "#9A8085", line: "rgba(42,27,30,.09)", primary: "#C2456B", onPrimary: "#FFFFFF", primarySoft: "rgba(194,69,107,.10)", accent: "#5F9470", glass: "rgba(255,252,252,.66)", glassEdge: "rgba(255,255,255,.9)", shadow: shadowL(350) },
    dark: { bg: "#170F12", wash: "radial-gradient(900px 600px at 0% -10%, rgba(194,69,107,.28) 0%, transparent 60%), radial-gradient(800px 600px at 100% 110%, rgba(95,148,112,.2) 0%, transparent 60%), linear-gradient(180deg,#191013,#130C0F)", surface: "#21171A", surface2: "#2C1F23", text: "#F6E9EC", text2: "#D3BCC2", muted: "#9C858B", line: "rgba(246,233,236,.08)", primary: "#F08FAE", onPrimary: "#3A0E1C", primarySoft: "rgba(240,143,174,.15)", accent: "#9CCBA6", glass: "rgba(33,23,26,.6)", glassEdge: "rgba(255,220,230,.06)", shadow: shadowD },
  },
  {
    id: "grove", name: "Grove", tagline: "Kelp forest greens and honey light.", ui: SANS, display: "'Bricolage Grotesque', 'Geist', sans-serif", radius: 16,
    light: { bg: "#F2F5EF", wash: "radial-gradient(900px 600px at 100% -10%, #DCEBCF 0%, transparent 60%), radial-gradient(800px 600px at 0% 100%, #F6E6C0 0%, transparent 60%), linear-gradient(180deg,#F4F6F0,#EDF1E8)", surface: "#FDFEFB", surface2: "#E6ECE0", text: "#18251B", text2: "#3F5142", muted: "#748576", line: "rgba(24,37,27,.09)", primary: "#2F6B3F", onPrimary: "#FFFFFF", primarySoft: "rgba(47,107,63,.11)", accent: "#C98F1E", glass: "rgba(253,254,251,.66)", glassEdge: "rgba(255,255,255,.9)", shadow: shadowL(110) },
    dark: { bg: "#0B120D", wash: "radial-gradient(900px 600px at 100% -10%, rgba(80,160,100,.25) 0%, transparent 60%), radial-gradient(800px 600px at 0% 110%, rgba(232,193,94,.14) 0%, transparent 60%), linear-gradient(180deg,#0C140E,#090F0B)", surface: "#141D16", surface2: "#1C281F", text: "#E4EEE4", text2: "#B6C8B8", muted: "#7F9482", line: "rgba(228,238,228,.08)", primary: "#7FCB8F", onPrimary: "#0B2412", primarySoft: "rgba(127,203,143,.15)", accent: "#E8C15E", glass: "rgba(20,29,22,.6)", glassEdge: "rgba(220,255,225,.06)", shadow: shadowD },
  },
  {
    id: "contrast", name: "High Contrast", tagline: "Maximum legibility. WCAG AAA text.", ui: SANS, display: SANS, radius: 12,
    light: { bg: "#FFFFFF", wash: "linear-gradient(#FFFFFF,#FFFFFF)", surface: "#FFFFFF", surface2: "#EFEFEF", text: "#000000", text2: "#111111", muted: "#3A3A3A", line: "rgba(0,0,0,.55)", primary: "#0037A8", onPrimary: "#FFFFFF", primarySoft: "rgba(0,55,168,.12)", accent: "#A30019", glass: "#FFFFFF", glassEdge: "rgba(0,0,0,0)", shadow: "none" },
    dark: { bg: "#000000", wash: "linear-gradient(#000,#000)", surface: "#000000", surface2: "#1A1A1A", text: "#FFFFFF", text2: "#F2F2F2", muted: "#CFCFCF", line: "rgba(255,255,255,.6)", primary: "#8AB8FF", onPrimary: "#000000", primarySoft: "rgba(138,184,255,.2)", accent: "#FFB4AB", glass: "#000000", glassEdge: "rgba(0,0,0,0)", shadow: "none" },
  },
];

export const themeById = (id: string | null | undefined) => THEMES.find((t) => t.id === id) ?? THEMES[0];

/** Material-style dynamic theme from a seed hue (used by the custom theme builder). */
export function themeFromSeed(hue: number, name = "Custom"): Theme {
  const h = Math.round(hue) % 360;
  const a = (h + 150) % 360;
  return {
    id: "custom", name, tagline: "Generated from your seed color", ui: SANS, display: SANS, radius: 20,
    light: { bg: `hsl(${h} 30% 96.5%)`, wash: `radial-gradient(900px 600px at 0% -10%, hsl(${h} 70% 88%) 0%, transparent 60%), radial-gradient(800px 600px at 100% 100%, hsl(${a} 60% 90%) 0%, transparent 60%), linear-gradient(180deg, hsl(${h} 30% 97%), hsl(${h} 25% 94%))`, surface: `hsl(${h} 40% 99.5%)`, surface2: `hsl(${h} 24% 92%)`, text: `hsl(${h} 35% 11%)`, text2: `hsl(${h} 16% 30%)`, muted: `hsl(${h} 10% 47%)`, line: `hsl(${h} 30% 15% / .1)`, primary: `hsl(${h} 58% 40%)`, onPrimary: "#fff", primarySoft: `hsl(${h} 58% 40% / .12)`, accent: `hsl(${a} 62% 45%)`, glass: `hsl(${h} 40% 99% / .64)`, glassEdge: "rgba(255,255,255,.9)", shadow: shadowL(h) },
    dark: { bg: `hsl(${h} 30% 7%)`, wash: `radial-gradient(900px 600px at 0% -10%, hsl(${h} 60% 30% / .45) 0%, transparent 60%), radial-gradient(800px 600px at 100% 110%, hsl(${a} 50% 30% / .3) 0%, transparent 60%), linear-gradient(180deg, hsl(${h} 30% 8%), hsl(${h} 30% 6%))`, surface: `hsl(${h} 24% 11%)`, surface2: `hsl(${h} 20% 15%)`, text: `hsl(${h} 30% 92%)`, text2: `hsl(${h} 14% 74%)`, muted: `hsl(${h} 10% 56%)`, line: `hsl(${h} 40% 90% / .08)`, primary: `hsl(${h} 70% 74%)`, onPrimary: `hsl(${h} 60% 14%)`, primarySoft: `hsl(${h} 70% 74% / .16)`, accent: `hsl(${a} 60% 70%)`, glass: `hsl(${h} 24% 11% / .6)`, glassEdge: "rgba(255,255,255,.06)", shadow: shadowD },
  };
}

export function themeVars(t: Theme, mode: Mode): CSSProperties {
  const k = t[mode];
  const v: Record<string, string> = {
    "--bg": k.bg, "--wash": k.wash, "--surface": k.surface, "--surface2": k.surface2, "--text": k.text, "--text2": k.text2,
    "--muted": k.muted, "--line": k.line, "--primary": k.primary, "--on-primary": k.onPrimary, "--primary-soft": k.primarySoft,
    "--accent": k.accent, "--glass": k.glass, "--glass-edge": k.glassEdge, "--shadow": k.shadow,
    "--r": `${t.radius}px`, "--font-ui": t.ui, "--font-display": t.display,
  };
  return { ...(v as CSSProperties), fontFamily: t.ui, color: k.text, colorScheme: mode };
}

export const glass: CSSProperties = {
  background: "var(--glass)",
  backdropFilter: "blur(26px) saturate(1.7)",
  WebkitBackdropFilter: "blur(26px) saturate(1.7)",
  border: "1px solid var(--line)",
  boxShadow: "inset 0 1px 0 var(--glass-edge), var(--shadow)",
};
export const card: CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--line)",
  boxShadow: "var(--shadow)",
};

export function useParams() {
  return useMemo(() => new URLSearchParams(typeof window !== "undefined" ? window.location.search : ""), []);
}

/* ---------- Logo system ---------- */
export type Concept = "haven" | "tideline" | "inlet";

/** The bare mark, drawn in a 100×100 box. */
export function MarkShape({ concept = "haven", color = "currentColor", pearl }: { concept?: Concept; color?: string; pearl?: string }) {
  const raw = useId();
  const id = "m" + raw.replace(/[^a-zA-Z0-9]/g, "");
  const p = pearl ?? color;
  if (concept === "tideline") {
    return (
      <g>
        <path d="M31 13h38a9 9 0 0 1 9 9v61a4 4 0 0 1-6.4 3.2L50 70.5 28.4 86.2A4 4 0 0 1 22 83V22a9 9 0 0 1 9-9Z" fill={color} />
        <path d="M34 39c5.3-4.7 10.7-4.7 16 0s10.7 4.7 16 0" stroke={p} strokeWidth="6.5" strokeLinecap="round" fill="none" />
        <path d="M38 53c4-3.4 8-3.4 12 0s8 3.4 12 0" stroke={p} strokeOpacity=".55" strokeWidth="5" strokeLinecap="round" fill="none" />
      </g>
    );
  }
  if (concept === "inlet") {
    return (
      <g>
        <defs>
          <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
            <rect width="100" height="100" fill="white" />
            <circle cx="71" cy="42" r="20" fill="black" />
          </mask>
        </defs>
        <circle cx="46" cy="53" r="33" fill={color} mask={`url(#${id})`} />
        <circle cx="71" cy="42" r="8.5" fill={p} />
      </g>
    );
  }
  // haven — a sheltering arc (the cove) holding a pearl (the thing you saved)
  return (
    <g>
      <path d="M71.2 31.4A28 28 0 1 0 71.2 68.6" fill="none" stroke={color} strokeWidth="14.5" strokeLinecap="round" />
      <circle cx="55" cy="50" r="9.5" fill={p} />
    </g>
  );
}

export function Mark({ concept = "haven", size = 32, color = "currentColor", pearl, className }: { concept?: Concept; size?: number; color?: string; pearl?: string; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={className} aria-hidden>
      <MarkShape concept={concept} color={color} pearl={pearl} />
    </svg>
  );
}

export const SQUIRCLE = "M50 0C9.8 0 0 9.8 0 50s9.8 50 50 50 50-9.8 50-50S90.2 0 50 0Z";

export type IconVariant = "default" | "dark" | "tinted" | "clear" | "themed";
export type IconPalette = { from: string; to: string; mark: string; pearl: string };

export const BRAND: IconPalette = { from: "#1E8F93", to: "#0B4A5A", mark: "#FFFFFF", pearl: "#FFB088" };

export function paletteFromTheme(t: Theme, mode: Mode = "light"): IconPalette {
  const k = t[mode];
  if (t.id === "lagoon") return BRAND;
  if (t.id === "paper") return { from: "#FBF6EC", to: "#E9E0CF", mark: "#1F1B16", pearl: "#C2410C" };
  if (t.id === "graphite") return { from: "#3A3A3E", to: "#151517", mark: "#F5F5F7", pearl: "#3B8BFF" };
  if (t.id === "contrast") return { from: "#000", to: "#000", mark: "#FFF", pearl: "#FFF" };
  return { from: k.primary, to: mode === "light" ? t.dark.surface2 : t.dark.bg, mark: "#FFFFFF", pearl: t.light.accent };
}

/** App icon: squircle container + mark. Mimics iOS 18 / macOS / Material variants. */
export function AppIcon({ size = 64, concept = "haven", variant = "default", palette = BRAND, shape = "squircle", shadow = true }: { size?: number; concept?: Concept; variant?: IconVariant; palette?: IconPalette; shape?: "squircle" | "circle" | "none"; shadow?: boolean }) {
  const raw = useId();
  const id = "i" + raw.replace(/[^a-zA-Z0-9]/g, "");
  const bgFill = variant === "dark" ? "#0B0D0E" : variant === "tinted" ? "#141414" : variant === "clear" ? "rgba(255,255,255,.22)" : variant === "themed" ? "#D7E8E6" : `url(#${id}g)`;
  const markColor = variant === "dark" ? palette.from === "#000" ? "#fff" : "#5CD2C9" : variant === "tinted" ? "#E8E8E8" : variant === "clear" ? "rgba(255,255,255,.95)" : variant === "themed" ? "#0E4E55" : palette.mark;
  const pearl = variant === "dark" ? "#FFB088" : variant === "tinted" ? "#BDBDBD" : variant === "clear" ? "rgba(255,255,255,.7)" : variant === "themed" ? "#0E4E55" : palette.pearl;
  const clip = shape === "circle" ? <circle cx="50" cy="50" r="50" /> : <path d={SQUIRCLE} />;
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden style={shadow && shape !== "none" ? { filter: `drop-shadow(0 ${size * 0.04}px ${size * 0.08}px rgba(0,0,0,.18))` } : undefined}>
      <defs>
        <linearGradient id={`${id}g`} x1="15" y1="0" x2="85" y2="100" gradientUnits="userSpaceOnUse">
          <stop stopColor={palette.from} />
          <stop offset="1" stopColor={palette.to} />
        </linearGradient>
        <linearGradient id={`${id}h`} x1="50" y1="0" x2="50" y2="55" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fff" stopOpacity={variant === "clear" ? ".55" : ".28"} />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}c`}>{clip}</clipPath>
      </defs>
      {shape !== "none" && (
        <g clipPath={`url(#${id}c)`}>
          <rect width="100" height="100" fill={bgFill} />
          {variant !== "tinted" && variant !== "themed" && <rect width="100" height="55" fill={`url(#${id}h)`} />}
          {variant === "dark" && <rect width="100" height="100" fill="url(#none)" />}
        </g>
      )}
      {shape !== "none" && <path d={shape === "circle" ? "M50 .5a49.5 49.5 0 1 1 0 99 49.5 49.5 0 0 1 0-99Z" : SQUIRCLE} fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="1" />}
      <svg x={shape === "none" ? 0 : 19} y={shape === "none" ? 0 : 19} width={shape === "none" ? 100 : 62} height={shape === "none" ? 100 : 62} viewBox="0 0 100 100">
        <MarkShape concept={concept} color={markColor} pearl={pearl} />
      </svg>
    </svg>
  );
}

/** The legacy logo (for before/after). */
export function LegacyIcon({ size = 64 }: { size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width={size} height={size} fill="none" aria-hidden>
      <defs>
        <linearGradient id="lg-g" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse"><stop stopColor="#2E8F96" /><stop offset="1" stopColor="#1B5F70" /></linearGradient>
        <linearGradient id="lg-s" x1="20" y1="18" x2="44" y2="30" gradientUnits="userSpaceOnUse"><stop stopColor="#F7B58C" /><stop offset="1" stopColor="#EE8A62" /></linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="18" fill="url(#lg-g)" />
      <circle cx="32" cy="27" r="9" fill="url(#lg-s)" />
      <path d="M10 38c6-4 10-4 15 0s10 4 15 0 10-4 14 0v12a10 10 0 0 1-10 10H20a10 10 0 0 1-10-10V38Z" fill="#E9F5F3" fillOpacity=".92" />
      <path d="M14 46c5-3 8-3 12 0s8 3 12 0 8-3 12 0" stroke="#2E8F96" strokeOpacity=".45" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Wordmark({ size = 22, color = "var(--text)", icon = 28, palette = BRAND, concept = "haven" }: { size?: number; color?: string; icon?: number; palette?: IconPalette; concept?: Concept }) {
  return (
    <div className="flex items-center" style={{ gap: icon * 0.36 }}>
      <AppIcon size={icon} palette={palette} concept={concept} />
      <span style={{ fontFamily: SANS, fontWeight: 650, fontSize: size, letterSpacing: "-0.035em", color, lineHeight: 1 }}>cove</span>
    </div>
  );
}

/* ---------- Mini helpers ---------- */
export function Eyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`uppercase ${className}`} style={{ fontFamily: "'Geist Mono', ui-monospace, monospace", fontSize: 11, letterSpacing: ".14em", color: "var(--muted)" }}>{children}</div>;
}

/** A split light/dark swatch used across theme pickers. */
export function ThemeSwatch({ t, size = 40, active = false }: { t: Theme; size?: number; active?: boolean }) {
  return (
    <span
      className="relative inline-grid place-items-center rounded-full"
      style={{
        width: size, height: size,
        background: `linear-gradient(135deg, ${t.light.bg} 0 50%, ${t.dark.bg} 50% 100%)`,
        boxShadow: active ? `0 0 0 2px var(--surface), 0 0 0 4px var(--primary)` : "inset 0 0 0 1px rgba(0,0,0,.12)",
      }}
    >
      <span className="rounded-full" style={{ width: size * 0.42, height: size * 0.42, background: `linear-gradient(135deg, ${t.light.primary} 0 50%, ${t.dark.primary} 50% 100%)`, boxShadow: `0 0 0 2px ${t.light.surface}` }} />
    </span>
  );
}

/* ---------- Fake library data ---------- */
export type FakeDial = { title: string; domain: string; hue: number; letter: string; layout: "hero" | "grid" | "doc" | "video" | "dash"; visits?: string };
export const DIALS: FakeDial[] = [
  { title: "Linear — Cove roadmap", domain: "linear.app", hue: 245, letter: "L", layout: "dash", visits: "Opened 2h ago" },
  { title: "Figma — Cove 2.0 identity", domain: "figma.com", hue: 12, letter: "F", layout: "grid", visits: "Opened today" },
  { title: "Material 3 — Color system", domain: "m3.material.io", hue: 275, letter: "M", layout: "doc", visits: "Saved yesterday" },
  { title: "Human Interface Guidelines", domain: "developer.apple.com", hue: 210, letter: "", layout: "hero", visits: "Opened 3d ago" },
  { title: "The Verge", domain: "theverge.com", hue: 330, letter: "V", layout: "hero", visits: "12 visits" },
  { title: "GitHub — cove/api-server", domain: "github.com", hue: 220, letter: "G", layout: "dash", visits: "Opened 1h ago" },
  { title: "Lo-fi beats to save links to", domain: "youtube.com", hue: 0, letter: "▶", layout: "video", visits: "31 visits" },
  { title: "Vercel — Deployments", domain: "vercel.com", hue: 0, letter: "▲", layout: "dash", visits: "Opened 5h ago" },
  { title: "MDN — backdrop-filter", domain: "developer.mozilla.org", hue: 200, letter: "M", layout: "doc", visits: "Saved last week" },
  { title: "Dribbble — Calm interfaces", domain: "dribbble.com", hue: 320, letter: "D", layout: "grid", visits: "4 visits" },
];

export function Favicon({ d, size = 18 }: { d: FakeDial; size?: number }) {
  const mono = d.domain === "vercel.com" || d.domain === "github.com" || d.domain === "developer.apple.com";
  return (
    <span className="inline-grid shrink-0 place-items-center font-semibold" style={{ width: size, height: size, borderRadius: size * 0.28, fontSize: size * 0.56, background: mono ? "#111" : `hsl(${d.hue} 70% 52%)`, color: "#fff", lineHeight: 1, boxShadow: mono ? "inset 0 0 0 1px rgba(255,255,255,.18)" : undefined }}>
      {d.letter}
    </span>
  );
}

/** Faux website thumbnail rendered with CSS so mockups need no network images. */
export function Thumb({ d, dark = false }: { d: FakeDial; dark?: boolean }) {
  const h = d.hue;
  const page = dark ? `hsl(${h} 20% 10%)` : `hsl(${h} 30% 98%)`;
  const ink = dark ? `hsl(${h} 15% 80% / .5)` : `hsl(${h} 25% 25% / .22)`;
  const strong = `hsl(${h} 70% ${dark ? 60 : 55}%)`;
  return (
    <div className="relative h-full w-full overflow-hidden" style={{ background: page }}>
      <div className="flex items-center gap-1 px-2.5 py-2" style={{ borderBottom: `1px solid ${ink}` }}>
        <span className="h-1.5 w-6 rounded-full" style={{ background: strong }} />
        <span className="ml-auto h-1 w-4 rounded-full" style={{ background: ink }} />
        <span className="h-1 w-4 rounded-full" style={{ background: ink }} />
        <span className="h-1 w-4 rounded-full" style={{ background: ink }} />
      </div>
      {d.layout === "hero" && (
        <div className="p-2.5">
          <div className="h-12 rounded-md" style={{ background: `linear-gradient(120deg, hsl(${h} 80% 60%), hsl(${(h + 40) % 360} 80% 65%))` }} />
          <div className="mt-2 h-1.5 w-3/4 rounded-full" style={{ background: ink }} />
          <div className="mt-1 h-1.5 w-1/2 rounded-full" style={{ background: ink }} />
        </div>
      )}
      {d.layout === "grid" && (
        <div className="grid grid-cols-3 gap-1.5 p-2.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-7 rounded" style={{ background: `hsl(${(h + i * 28) % 360} 70% ${dark ? 40 : 75}%)` }} />
          ))}
        </div>
      )}
      {d.layout === "doc" && (
        <div className="flex gap-2 p-2.5">
          <div className="w-1/4 space-y-1">{[1, 2, 3, 4].map((i) => <div key={i} className="h-1 rounded-full" style={{ background: ink }} />)}</div>
          <div className="flex-1 space-y-1">
            <div className="h-2.5 w-2/3 rounded" style={{ background: strong, opacity: 0.8 }} />
            {[1, 2, 3, 4, 5].map((i) => <div key={i} className="h-1 rounded-full" style={{ background: ink, width: `${90 - i * 7}%` }} />)}
          </div>
        </div>
      )}
      {d.layout === "video" && (
        <div className="p-2.5">
          <div className="grid h-14 place-items-center rounded-md" style={{ background: dark ? "#000" : "#161616" }}>
            <span className="grid h-5 w-7 place-items-center rounded-md text-[8px] text-white" style={{ background: "#FF0033" }}>▶</span>
          </div>
          <div className="mt-2 h-1.5 w-2/3 rounded-full" style={{ background: ink }} />
        </div>
      )}
      {d.layout === "dash" && (
        <div className="flex gap-1.5 p-2.5">
          <div className="w-1/5 space-y-1">{[1, 2, 3, 4, 5].map((i) => <div key={i} className="h-1.5 rounded" style={{ background: i === 2 ? strong : ink }} />)}</div>
          <div className="flex-1 space-y-1">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-1 rounded px-1 py-0.5" style={{ background: dark ? "rgba(255,255,255,.04)" : "rgba(0,0,0,.03)" }}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: i % 2 ? strong : ink }} />
                <span className="h-1 flex-1 rounded-full" style={{ background: ink }} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

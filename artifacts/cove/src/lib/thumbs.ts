/*
 * Minimal, text-free tile pictures (the look from the Cove 2.0 mockups).
 *
 * Real screenshots and preview images are full of small text, which reads as noise at tile
 * size. Instead we draw an abstract "page" in the site's own colour, with a layout that hints
 * at what the page is (article, video, repo, shop...). Pure TypeScript: the web app and the
 * browser extension both use it (the extension gets a bundled copy, see scripts/src/build-brand.ts).
 */

export type ThumbLayout = "hero" | "grid" | "doc" | "video" | "dash";
export type SiteTone = { hue: number; sat: number };

/** True when the user chose this picture in the edit drawer (an upload, an image link or a page capture). Pictures Cove picked itself (preview image, automatic capture, site icon) are not. */
export function isUserPicture(source: string | null | undefined): boolean {
  return source === "upload" || source === "custom" || source === "capture";
}

export type ThumbMode = "picture" | "soft" | "minimal" | "logo";

/**
 * How a tile picture is drawn. The Framed tile style always shows the real page picture, and the
 * site's logo on white when there is none. Every other style follows Settings → Tile pictures,
 * except that a picture the user chose always shows as it is.
 */
export function thumbMode(o: { hasPicture: boolean; userPicked: boolean; style: "minimal" | "soft" | "picture"; framed?: boolean }): ThumbMode {
  if (o.framed) return o.hasPicture ? "picture" : "logo";
  return o.hasPicture && (o.userPicked || o.style === "picture") ? "picture" : o.hasPicture && o.style === "soft" ? "soft" : "minimal";
}

/** Hues for well-known sites. sat < 0.2 = a monochrome brand. */
const BRANDS: Record<string, [number, number]> = {
  "github.com": [220, 0.08], "gitlab.com": [18, 1], "youtube.com": [0, 1], "youtu.be": [0, 1], "google.com": [217, 0.9],
  "mail.google.com": [4, 1], "drive.google.com": [140, 0.8], "docs.google.com": [214, 1], "figma.com": [12, 1],
  "linear.app": [245, 0.9], "notion.so": [0, 0.06], "vercel.com": [0, 0.04], "x.com": [0, 0.04], "twitter.com": [203, 0.9],
  "reddit.com": [16, 1], "linkedin.com": [210, 0.95], "stackoverflow.com": [27, 1], "wikipedia.org": [0, 0.05],
  "amazon.com": [33, 1], "amazon.in": [33, 1], "netflix.com": [357, 1], "spotify.com": [141, 0.9], "medium.com": [0, 0.05],
  "dribbble.com": [330, 0.9], "behance.net": [220, 1], "apple.com": [210, 0.06], "developer.apple.com": [210, 0.3],
  "microsoft.com": [206, 0.9], "slack.com": [300, 0.7], "discord.com": [235, 0.9], "developer.mozilla.org": [200, 0.7],
  "npmjs.com": [0, 0.9], "openai.com": [165, 0.5], "chatgpt.com": [165, 0.5], "claude.ai": [18, 0.75], "anthropic.com": [18, 0.55],
  "theverge.com": [330, 1], "nytimes.com": [0, 0.04], "bbc.com": [0, 0.8], "news.ycombinator.com": [24, 1],
  "instagram.com": [330, 0.9], "facebook.com": [214, 0.9], "whatsapp.com": [142, 0.8], "web.whatsapp.com": [142, 0.8],
  "pinterest.com": [350, 1], "twitch.tv": [264, 0.9], "dropbox.com": [212, 1], "atlassian.net": [216, 1], "zoho.com": [200, 0.9],
  "m3.material.io": [275, 0.8], "tailwindcss.com": [190, 0.9], "react.dev": [193, 0.9], "flipkart.com": [216, 1],
};

const VIDEO_SITES = ["youtube.com", "youtu.be", "vimeo.com", "netflix.com", "twitch.tv", "primevideo.com", "hotstar.com", "disneyplus.com"];
const GRID_SITES = ["dribbble.com", "behance.net", "pinterest.com", "instagram.com", "figma.com", "unsplash.com", "amazon.com", "amazon.in", "flipkart.com", "etsy.com"];
const DASH_SITES = ["github.com", "gitlab.com", "linear.app", "vercel.com", "notion.so", "atlassian.net", "mail.google.com", "slack.com"];

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const bare = (domain: string) => domain.toLowerCase().replace(/^www\./, "");
function lookup<T>(domain: string, table: Record<string, T> | string[]): T | boolean | undefined {
  const d = bare(domain);
  const parts = d.split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts.slice(i).join(".");
    if (Array.isArray(table)) { if (table.includes(key)) return true; }
    else if (key in table) return table[key];
  }
  return undefined;
}

/** The colour we draw a site in: a curated brand hue, else a stable hue from the domain name. */
export function brandTone(domain: string): SiteTone | null {
  const b = lookup(domain, BRANDS) as [number, number] | undefined;
  return b ? { hue: b[0], sat: b[1] } : null;
}
export function hashedTone(domain: string): SiteTone {
  return { hue: hashString(bare(domain)) % 360, sat: 0.85 };
}

/**
 * The tone for a site colour Cove read from the page (#rrggbb, from the server). Anything that
 * isn't exactly a 6-digit hex is ignored, so only numbers ever reach the SVG.
 */
export function toneFromHex(hex: string | null | undefined): SiteTone | null {
  const m = typeof hex === "string" ? /^#([0-9a-f]{6})$/i.exec(hex) : null;
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return null; // grey: no hue to draw in
  const l = (max + min) / 2;
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { hue: Math.round(((h * 60) + 360) % 360), sat: Math.max(0.3, Math.min(1, s)) };
}

export function layoutFor(contentType: string | null | undefined, domain: string): ThumbLayout {
  if (lookup(domain, VIDEO_SITES)) return "video";
  if (lookup(domain, DASH_SITES)) return "dash";
  if (lookup(domain, GRID_SITES)) return "grid";
  switch ((contentType ?? "").toLowerCase()) {
    case "video": case "podcast": return "video";
    case "docs": case "article": case "reference": case "news": case "paper": case "pdf": case "course": case "forum": return "doc";
    case "repo": case "dashboard": case "tool": return "dash";
    case "product": case "social": return "grid";
    default: return "hero";
  }
}

const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${Math.round(((h % 360) + 360) % 360)},${Math.round(s)}%,${Math.round(l)}%,${a})`;

/** A small deterministic random source so two "doc" sites don't look identical. */
function rng(seed: number) {
  let x = seed || 1;
  return () => ((x = Math.imul(x ^ (x >>> 15), 2246822507) ^ Math.imul(x ^ (x >>> 13), 3266489909)) >>> 0) / 4294967296;
}

/** SVG document (200 x 125, 16:10) for a minimal page picture. */
export function minimalThumbSvg(opts: { tone: SiteTone; layout: ThumbLayout; dark: boolean; seed?: number; youtube?: boolean }): string {
  const { tone, layout, dark } = opts;
  const h = tone.hue;
  const k = Math.max(0, Math.min(1, tone.sat));
  const r = rng(opts.seed ?? 7);
  const page = dark ? hsl(h, 20 * k, 10) : hsl(h, 30 * k, 98);
  const ink = dark ? hsl(h, 15 * k, 80, 0.5) : hsl(h, 25 * k, 25, 0.22);
  const strong = hsl(h, 70 * k, dark ? 60 : 55);
  const rect = (x: number, y: number, w: number, hh: number, fill: string, rx = Math.min(hh / 2, 3), extra = "") =>
    `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${hh.toFixed(1)}" rx="${rx}" fill="${fill}"${extra}/>`;

  let body = "";
  // Site header: logo pill on the left, three menu pills on the right, hairline below.
  body += rect(12, 8, 26 + r() * 10, 5, strong);
  body += [136, 156, 176].map((x) => rect(x, 9, 14, 3.5, ink)).join("");
  body += `<rect x="0" y="20" width="200" height="1" fill="${ink}"/>`;

  if (layout === "hero") {
    body += `<defs><linearGradient id="hg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hsl(h, 80 * k, dark ? 46 : 62)}"/><stop offset="1" stop-color="${hsl(h + 40, 80 * k, dark ? 52 : 68)}"/></linearGradient></defs>`;
    body += rect(12, 30, 176, 56, "url(#hg)", 6);
    body += rect(12, 94, 120 + r() * 24, 5, ink);
    body += rect(12, 103, 70 + r() * 30, 5, ink);
  } else if (layout === "grid") {
    const w = (176 - 16) / 3;
    for (let i = 0; i < 6; i++) {
      const c = i % 3, row = Math.floor(i / 3);
      body += rect(12 + c * (w + 8), 30 + row * 44, w, 36, hsl(h + i * 28, 70 * k, dark ? 40 : 75), 4);
    }
  } else if (layout === "doc") {
    for (let i = 0; i < 4; i++) body += rect(12, 32 + i * 8, 30 + r() * 10, 3, ink);
    body += rect(60, 30, 80 + r() * 25, 8, strong, 3, ` fill-opacity="0.8"`);
    for (let i = 1; i <= 6; i++) body += rect(60, 38 + i * 9, 128 * (0.96 - i * 0.06 - r() * 0.08), 3, ink);
  } else if (layout === "video") {
    body += rect(12, 30, 176, 62, dark ? "#000000" : "#161616", 6);
    const play = opts.youtube ? "#FF0033" : strong;
    body += rect(88, 53, 24, 16, play, 4);
    body += `<path d="M97.5 57.5v7l6-3.5z" fill="#FFFFFF"/>`;
    body += rect(12, 100, 104 + r() * 24, 5, ink);
  } else {
    for (let i = 0; i < 5; i++) body += rect(12, 30 + i * 9, 30, 5, i === 1 ? strong : ink, 2);
    const rowBg = dark ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.03)";
    for (let i = 0; i < 4; i++) {
      const y = 30 + i * 18;
      body += rect(52, y, 136, 14, rowBg, 3);
      body += `<circle cx="60" cy="${y + 7}" r="2.5" fill="${i % 2 === 0 ? strong : ink}"/>`;
      body += rect(68, y + 5.5, 60 + r() * 50, 3, ink);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 125" preserveAspectRatio="xMidYMin slice"><rect width="200" height="125" fill="${page}"/>${body}</svg>`;
}

// ---------------------------------------------------------------- drawn from the real page

export type SiteBlockKind = "nav" | "side" | "hero" | "img" | "btn" | "head" | "text";
/** One part of the page's first screen; x/y/w/h are percent of a 16:10 viewport. */
export type SiteBlock = { k: SiteBlockKind; x: number; y: number; w: number; h: number; c: string | null };
export type SiteLayout = { v: number; bg: string | null; blocks: SiteBlock[] };

const KINDS: SiteBlockKind[] = ["nav", "side", "hero", "img", "btn", "head", "text"];
const HEX = /^#[0-9a-f]{6}$/i;
const safeHex = (v: unknown): string | null => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : null);
const finite = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null;

/** Re-checks a stored layout (it came from a website via the server): only known kinds, numbers and #rrggbb. */
export function cleanSiteLayout(raw: unknown): SiteLayout | null {
  const r = raw as { blocks?: unknown; bg?: unknown } | null | undefined;
  if (!r || !Array.isArray(r.blocks)) return null;
  const blocks: SiteBlock[] = [];
  for (const item of r.blocks.slice(0, 64)) {
    const b = (item ?? {}) as Record<string, unknown>;
    const k = b.k as SiteBlockKind;
    const x = finite(b.x, 0, 100), y = finite(b.y, 0, 100), w = finite(b.w, 0, 100), h = finite(b.h, 0, 100);
    if (!KINDS.includes(k) || x === null || y === null || w === null || h === null || w < 1 || h < 0.5) continue;
    blocks.push({ k, x, y, w: Math.min(w, 100 - x), h: Math.min(h, 100 - y), c: safeHex(b.c) });
  }
  return blocks.length >= 2 ? { v: 1, bg: safeHex(r.bg), blocks } : null;
}

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const hexLum = (hex: string) => {
  const [r, g, b] = hexRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};
/** A colour with real hue (not near-grey), worth using as is. */
const chromatic = (hex: string) => {
  const [r, g, b] = hexRgb(hex);
  return Math.max(r, g, b) - Math.min(r, g, b) > 40;
};

/**
 * SVG (200 x 125) drawn from the page's own layout: each part keeps its position and rough size,
 * but is reduced to a calm shape (bars for text, soft panels for pictures). Never contains text.
 */
export function layoutThumbSvg(opts: { layout: SiteLayout; tone: SiteTone; dark: boolean; seed?: number }): string {
  const { layout, tone, dark } = opts;
  const h = tone.hue;
  const k = Math.max(0, Math.min(1, tone.sat));
  const r = rng(opts.seed ?? 7);
  // The page colour: the site's own background when it matches the tile's light/dark, else a tinted neutral.
  const bg = layout.bg && (hexLum(layout.bg) < 0.45) === dark ? layout.bg : null;
  const page = bg ?? (dark ? hsl(h, 20 * k, 10) : hsl(h, 30 * k, 98));
  const ink = dark ? hsl(h, 15 * k, 80, 0.45) : hsl(h, 25 * k, 25, 0.2);
  const panel = dark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.035)";
  const strong = hsl(h, 70 * k, dark ? 60 : 55);
  const sx = (v: number) => (v * 2).toFixed(1);
  const sy = (v: number) => (v * 1.25).toFixed(1);
  const rect = (x: number, y: number, w: number, hh: number, fill: string, rx: number, extra = "") =>
    `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(0, w).toFixed(1)}" height="${Math.max(0, hh).toFixed(1)}" rx="${rx.toFixed(1)}" fill="${fill}"${extra}/>`;
  // A block's own colour only when it fits the tile (no white panels on a dark tile and so on).
  const own = (c: string | null, want: "panel" | "accent") => {
    if (!c) return null;
    if (want === "accent") return chromatic(c) ? c : null;
    return (hexLum(c) < 0.45) === dark && (bg === null || c !== bg) ? c : null;
  };

  let defs = "";
  let body = "";
  let heads = 0;
  let pics = 0;
  for (const b of layout.blocks) {
    const x = b.x * 2, y = b.y * 1.25, w = b.w * 2, hh = b.h * 1.25;
    switch (b.k) {
      case "nav": {
        const fill = own(b.c, "panel") ?? own(b.c, "accent");
        if (fill) body += rect(x, y, w, hh, fill, 0);
        const mid = y + hh / 2;
        const onFill = fill ? (hexLum(fill) < 0.45 ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.25)") : ink;
        body += rect(x + 10, mid - 2.5, 22 + r() * 12, 5, fill && chromatic(fill) ? onFill : strong, 2.5);
        const items = 2 + Math.floor(r() * 3);
        for (let i = 0; i < items; i++) body += rect(x + w - 12 - (items - i) * 20, mid - 1.75, 14, 3.5, onFill, 1.75);
        if (!fill) body += `<rect x="${sx(b.x)}" y="${(y + hh).toFixed(1)}" width="${sx(b.w)}" height="0.8" fill="${ink}"/>`;
        break;
      }
      case "side":
        body += rect(x, y, w, hh, own(b.c, "panel") ?? panel, 2);
        break;
      case "hero":
      case "img": {
        const id = `g${pics}`;
        const shift = (pics * 37 + r() * 30) % 360;
        const accent = own(b.c, "accent");
        const l1 = dark ? 34 : 70, l2 = dark ? 44 : 80;
        const c1 = accent ?? hsl(h + shift * 0.3, 65 * k, l1);
        const c2 = hsl(h + 30 + shift * 0.3, 65 * k, l2);
        defs += `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>`;
        body += rect(x, y, w, hh, `url(#${id})`, Math.min(6, hh / 4, w / 4), b.k === "hero" ? "" : ` fill-opacity="0.85"`);
        pics++;
        break;
      }
      case "head": {
        const bar = Math.max(3, Math.min(8, hh * 0.6));
        body += rect(x, y + (hh - bar) / 2, Math.min(w, 120), bar, heads === 0 ? strong : ink, bar / 2, heads === 0 ? ` fill-opacity="0.85"` : "");
        heads++;
        break;
      }
      case "text": {
        const lines = Math.max(1, Math.min(4, Math.round(hh / 6)));
        const gap = lines > 1 ? (hh - 3) / (lines - 1) : 0;
        for (let i = 0; i < lines; i++) {
          const lw = i === lines - 1 && lines > 1 ? w * (0.45 + r() * 0.35) : w * (0.85 + r() * 0.15);
          body += rect(x, y + (lines > 1 ? i * gap : (hh - 3) / 2), lw, 3, ink, 1.5);
        }
        break;
      }
      case "btn": {
        const fill = own(b.c, "accent") ?? strong;
        body += rect(x, y, w, Math.max(4, hh), fill, Math.min(Math.max(4, hh) / 2, 4));
        break;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 125" preserveAspectRatio="xMidYMin slice"><rect width="200" height="125" fill="${page}"/>${defs ? `<defs>${defs}</defs>` : ""}${body}</svg>`;
}

export const svgDataUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/**
 * The colour a tile is drawn in, in priority order: the curated brand list, then the colour Cove
 * read from the site itself (theme-color or rendered background), then a stable hue from the name.
 */
export function toneFor(domain: string, siteColor?: string | null): SiteTone {
  const d = bare(domain || "site");
  return brandTone(d) ?? toneFromHex(siteColor) ?? hashedTone(d);
}

/**
 * Whether a minimal tile is drawn dark. A site Cove has seen render dark (or light) is drawn that
 * way in either app theme, so the tile resembles the page; sites not yet checked follow the app.
 */
export function tileDark(appDark: boolean, siteDark?: boolean | null): boolean {
  return typeof siteDark === "boolean" ? siteDark : appDark;
}

/**
 * One call for the common case. `siteColor` is the dial's stored #rrggbb and `siteDark` whether
 * the page rendered dark, when Cove found them; `dark` is the app's current theme.
 */
export function minimalThumbUri(
  domain: string,
  contentType: string | null | undefined,
  dark: boolean,
  siteColor?: string | null,
  siteDark?: boolean | null,
  page?: { url?: string | null; layout?: unknown },
): string {
  const d = bare(domain || "site");
  const tone = toneFor(d, siteColor);
  const isDark = tileDark(dark, siteDark);
  // Seeded by the full address, so two pages on one site don't get identical tiles.
  const seed = hashString(page?.url ? page.url.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "") : d);
  const layout = cleanSiteLayout(page?.layout);
  if (layout) return svgDataUri(layoutThumbSvg({ layout, tone, dark: isDark, seed }));
  return svgDataUri(
    minimalThumbSvg({
      tone,
      layout: layoutFor(contentType, d),
      dark: isDark,
      seed,
      youtube: d.endsWith("youtube.com") || d === "youtu.be",
    }),
  );
}

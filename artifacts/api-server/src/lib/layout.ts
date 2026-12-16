/*
 * Page layout for minimal tile pictures.
 *
 * While the headless browser has a page open, Cove notes where the main parts of the first screen
 * sit (header bar, big images, headings, text, buttons, sidebars) and their colours. The tile is
 * then drawn from those shapes, so it resembles the real page without any of its text.
 *
 * Everything the page returns is untrusted: cleanLayout keeps only known kinds, numbers in range
 * and plain #rrggbb colours.
 */
import type { SiteLayoutData, SiteBlockKind } from "@workspace/datastore";
import { parseCssColor, toHex } from "./color";

export type { SiteLayoutData };

/** Runs inside the page (plain JS string: the server has no DOM types). Viewport units are 0-100. */
export const PROBE_LAYOUT = `(() => {
  const W = window.innerWidth, H = window.innerHeight, out = [];
  const clear = (c) => !c || c === "transparent" || /rgba\\(.*,\\s*0\\)$/.test(c);
  const bgOf = (el) => { const c = getComputedStyle(el).backgroundColor; return clear(c) ? null : c; };
  const shown = (el, r) => {
    if (r.width < 6 || r.height < 3 || r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W) return false;
    const s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05;
  };
  const push = (k, el, r, c) => {
    if (!shown(el, r) || out.length >= 160) return;
    const x = Math.max(0, r.left), y = Math.max(0, r.top), x2 = Math.min(W, r.right), y2 = Math.min(H, r.bottom);
    out.push({ k, x: x / W * 100, y: y / H * 100, w: (x2 - x) / W * 100, h: (y2 - y) / H * 100, c });
  };
  const textRect = (el) => { const rg = document.createRange(); rg.selectNodeContents(el); return rg.getBoundingClientRect(); };
  const nav = Array.from(document.querySelectorAll("header, [role=banner], nav")).find((el) => {
    const r = el.getBoundingClientRect();
    return r.top < H * 0.15 && r.width > W * 0.5 && r.height > 12 && r.height < H * 0.25;
  });
  if (nav) push("nav", nav, nav.getBoundingClientRect(), bgOf(nav));
  document.querySelectorAll("aside, [role=complementary]").forEach((el) => push("side", el, el.getBoundingClientRect(), bgOf(el)));
  document.querySelectorAll("img, video, canvas, iframe, svg").forEach((el) => {
    if (el.parentElement && el.parentElement.closest("svg")) return;
    const r = el.getBoundingClientRect(), a = r.width * r.height;
    if (a < W * H * 0.01) return;
    push(a > W * H * 0.15 ? "hero" : "img", el, r, bgOf(el));
  });
  let bgScan = 0;
  for (const el of document.querySelectorAll("section, div, main, article, figure, a")) {
    if (++bgScan > 1500) break;
    const s = getComputedStyle(el);
    if (!s.backgroundImage || !s.backgroundImage.includes("url(")) continue;
    const r = el.getBoundingClientRect(), a = r.width * r.height;
    if (a < W * H * 0.02) continue;
    push(a > W * H * 0.15 ? "hero" : "img", el, r, bgOf(el));
  }
  document.querySelectorAll("h1, h2, h3").forEach((el) => push("head", el, textRect(el), getComputedStyle(el).color));
  document.querySelectorAll("p, li, dd, blockquote").forEach((el) => {
    if (((el.innerText || "").trim()).length < 30) return;
    push("text", el, textRect(el), null);
  });
  document.querySelectorAll("button, [role=button], input[type=submit], a[class*=btn], a[class*=button], a[class*=Button]").forEach((el) => {
    const b = bgOf(el);
    if (b) push("btn", el, el.getBoundingClientRect(), b);
  });
  return { bg: bgOf(document.body) || bgOf(document.documentElement), blocks: out };
})()`;

const KINDS: SiteBlockKind[] = ["nav", "side", "hero", "img", "btn", "head", "text"];
const MAX_BLOCKS = 48;
const LIMITS: Partial<Record<SiteBlockKind, number>> = { nav: 1, side: 2, hero: 3, img: 10, btn: 6, head: 8, text: 18 };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
const round = (v: number) => Math.round(v * 10) / 10;

function colorHex(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const c = parseCssColor(v.slice(0, 64));
  return c && c.a >= 0.3 ? toHex(c) : null;
}

/** Whether block a lies (almost) entirely inside block b. */
const inside = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5;

/** Turns what the page probe returned into a small, safe layout, or null when there's too little. */
export function cleanLayout(raw: unknown): SiteLayoutData | null {
  const r = (raw ?? {}) as { blocks?: unknown; bg?: unknown };
  if (!Array.isArray(r.blocks)) return null;
  const counts = new Map<SiteBlockKind, number>();
  const blocks: SiteLayoutData["blocks"] = [];
  for (const item of r.blocks.slice(0, 200)) {
    const b = (item ?? {}) as Record<string, unknown>;
    const k = b.k as SiteBlockKind;
    if (!KINDS.includes(k)) continue;
    let x = num(b.x), y = num(b.y), w = num(b.w), h = num(b.h);
    if ([x, y, w, h].some(Number.isNaN)) continue;
    x = Math.max(0, Math.min(100, x));
    y = Math.max(0, Math.min(100, y));
    w = Math.max(0, Math.min(100 - x, w));
    h = Math.max(0, Math.min(100 - y, h));
    if (w < 1 || h < 0.6) continue;
    const block = { k, x: round(x), y: round(y), w: round(w), h: round(h), c: colorHex(b.c) };
    // Skip repeats (same kind, same place) and text that sits inside an image (captions over pictures).
    if (blocks.some((o) => (o.k === k && inside(block, o) && inside(o, block)) || ((o.k === "hero" || o.k === "img") && k !== "btn" && k !== "head" && inside(block, o))))
      continue;
    const n = counts.get(k) ?? 0;
    if (n >= (LIMITS[k] ?? MAX_BLOCKS)) continue;
    counts.set(k, n + 1);
    blocks.push(block);
    if (blocks.length >= MAX_BLOCKS) break;
  }
  if (blocks.length < 2) return null;
  // Draw order: panels first, then pictures, then text and buttons on top.
  blocks.sort((a, b) => KINDS.indexOf(a.k) - KINDS.indexOf(b.k));
  return { v: 1, bg: colorHex(r.bg), blocks };
}

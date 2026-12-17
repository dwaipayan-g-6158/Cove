import { MARKER_IDS } from "./auth-step";

/**
 * Reads from, and writes into, Zoho's same-origin sign-in / reset frame. The frame is the real Zoho form (Zoho owns every password field);
 * the host page only measures it, reads its toasts, and hands it Cove's colours. Rules live in small pure functions so they can be tested
 * without a browser.
 */

/** What the visibility rule needs to know about one element on the way up from a marker to <body>. */
export interface BoxFacts { visibility: string; opacity: string; overflow: string; width: number; height: number }

/**
 * First entry is the marker itself. A marker is shown unless it, or an ancestor that clips its children, is invisible.
 * Zoho hides the password field on the email step with a zero-height, overflow:hidden wrapper (#password_container.zeroheight):
 * the field is still "laid out" there, so a plain layout check would call the email step the password step.
 */
export function isShownThrough(chain: readonly BoxFacts[]): boolean {
  return chain.every((b, i) => {
    if (b.visibility === "hidden" || b.opacity === "0") return false;
    if (i === 0) return b.width > 0 && b.height > 0;
    return b.overflow === "visible" || (b.width >= 1 && b.height >= 1);
  });
}

function factsUp(el: Element): BoxFacts[] {
  const win = el.ownerDocument.defaultView;
  const chain: BoxFacts[] = [];
  if (!win || el.getClientRects().length === 0) return [{ visibility: "hidden", opacity: "0", overflow: "visible", width: 0, height: 0 }];
  for (let n: Element | null = el; n && n !== el.ownerDocument.documentElement; n = n.parentElement) {
    const cs = win.getComputedStyle(n);
    const r = n.getBoundingClientRect();
    chain.push({ visibility: cs.visibility, opacity: cs.opacity, overflow: cs.overflow, width: r.width, height: r.height });
  }
  return chain;
}

/** Ids from MARKER_IDS that are actually on screen right now (not display:none, not clipped to nothing). */
export function visibleMarkerIds(doc: Document): string[] {
  return MARKER_IDS.filter((id) => {
    const el = doc.getElementById(id);
    return !!el && isShownThrough(factsUp(el));
  });
}

/** One top-level block of the frame's <body>, as measured. */
export interface BlockBox { top: number; bottom: number; marginBottom: number; flow: boolean }

/**
 * Height the frame needs: the lowest in-flow block plus the same breathing room the form has above its first block.
 * Zoho's frame document has no doctype (quirks mode), so <html>, <body> and scrollHeight all stretch to the frame's own
 * height and can never report less: only the blocks' real bounds can shrink the frame again.
 */
export function heightFromBlocks(blocks: readonly BlockBox[]): number {
  const drawn = blocks.filter((b) => b.flow && b.bottom - b.top > 0);
  if (!drawn.length) return 0;
  const top = Math.max(0, Math.min(...drawn.map((b) => b.top)));
  const bottom = Math.max(...drawn.map((b) => b.bottom + b.marginBottom));
  return Math.ceil(bottom + top);
}

/** Height of what the form actually draws, so the frame can hug it. */
export function frameContentHeight(doc: Document): number {
  const win = doc.defaultView;
  if (!win || !doc.body) return 0;
  return heightFromBlocks(
    Array.from(doc.body.children).map((c) => {
      const cs = win.getComputedStyle(c);
      const r = c.getBoundingClientRect();
      // Document coordinates: if the frame was ever scrolled, viewport coordinates would under-report the height.
      return { top: r.top + win.scrollY, bottom: r.bottom + win.scrollY, marginBottom: parseFloat(cs.marginBottom) || 0, flow: cs.display !== "none" && cs.position !== "fixed" && cs.position !== "absolute" };
    }),
  );
}

/** Where a frame document's height stands: the height last applied, and a different reading still waiting for a second one to agree. */
export interface HeightState { applied: number | null; pending: number | null }

/**
 * Zoho animates between steps, so a single reading can be mid-animation (email to password read 233 px, then settled at 206). A document's first reading
 * applies at once, so the frame is revealed at its true size; after that a changed height needs two equal readings in a row. `recheck` asks the caller
 * for a quick second look instead of a full tick.
 */
export function settleHeight(s: HeightState, measured: number): { state: HeightState; apply: number | null; recheck: boolean } {
  if (s.applied === null) return { state: { applied: measured, pending: null }, apply: measured, recheck: false };
  if (Math.abs(measured - s.applied) <= 1) return { state: { applied: s.applied, pending: null }, apply: null, recheck: false };
  if (s.pending !== null && Math.abs(measured - s.pending) <= 1) return { state: { applied: measured, pending: null }, apply: measured, recheck: false };
  return { state: { applied: s.applied, pending: measured }, apply: null, recheck: true };
}

/**
 * True once Cove's theme sheet (public/catalyst-auth-theme.css) has been applied in the frame: it sets --cove-sheet on :root. Until then the frame is
 * Zoho's own light form, which on a dark card is a white box. Zoho's sheet, ours and Google's font stylesheet load one after another, so on a slow link
 * this window is long.
 */
export function hasCoveSheet(doc: Document): boolean {
  const win = doc.defaultView;
  return !!win && win.getComputedStyle(doc.documentElement).getPropertyValue("--cove-sheet").trim() !== "";
}

export interface FrameNotice { kind: "error" | "info"; text: string }

/** Zoho slides a toast in by setting an inline top of 20px, and out by a negative top (-100px / -150px). */
export function isToastShown(top: string | null | undefined): boolean {
  const n = parseFloat(top ?? "");
  return Number.isFinite(n) && n >= 0;
}

const TOASTS: { box: string; text: string; kind: FrameNotice["kind"] }[] = [
  { box: ".Errormsg", text: ".error_message", kind: "error" },
  { box: ".Alert", text: ".alert_message", kind: "info" },
];

/** The toast Zoho is showing right now ("OTP sent to ...", "Password should not be same as your last 1 password(s)"), if any. */
export function readFrameNotice(doc: Document): FrameNotice | null {
  for (const t of TOASTS) {
    const box = doc.querySelector<HTMLElement>(t.box);
    if (!box || !isToastShown(box.style.top)) continue;
    const text = (box.querySelector(t.text)?.textContent ?? "").replace(/\s+/g, " ").trim();
    if (text) return { kind: t.kind, text };
  }
  return null;
}

/** The link in Zoho's "You have not set a password for this account" banner (an address invited but never confirmed). */
export const NO_PASSWORD_LINK = ".nopassword_container .goToForgotPassword";

const routedDocs = new WeakSet<Document>();

/**
 * Hands a click on that link to `go` instead of Zoho. Zoho's own handler posts a bare form to /password with no css_url, which comes back
 * as an unstyled page inside the card; Cove's /recover page is the same reset, themed. Capture phase, once per frame document (a navigation
 * inside the frame makes a new document, which the next tick binds again).
 */
export function routeNoPasswordLink(doc: Document, go: () => void): void {
  if (routedDocs.has(doc)) return;
  routedDocs.add(doc);
  doc.addEventListener("click", (e) => {
    if (!(e.target as Element | null)?.closest?.(NO_PASSWORD_LINK)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    go();
  }, true);
}

/** Reads a CSS custom property's current value from the host page (empty when unset). */
export type TokenReader = (name: string) => string;

const NOT_WEB_FONT = /^(geist|dm sans|system-ui|ui-sans-serif|sans-serif|serif|monospace|-apple-system|segoe ui|inherit)$/i;

/** The Google Fonts import for a host font that is not already one of Cove's own, or "". */
export function googleFontImport(stack: string): string {
  const first = (stack.split(",")[0] ?? "").replace(/['"]/g, "").trim();
  if (!first || NOT_WEB_FONT.test(first)) return "";
  return `@import url("https://fonts.googleapis.com/css2?family=${encodeURIComponent(first).replace(/%20/g, "+")}:wght@400;500;600&display=swap");\n`;
}

/**
 * The :root block that gives the frame Cove's live colours and fonts. Host tokens are bare HSL triplets ("184 62% 30%"), so each one is
 * wrapped in hsl(). A token the host has not set is left out and the frame keeps its light default from catalyst-auth-theme.css.
 */
export function frameTokenCss(read: TokenReader, dark: boolean): string {
  const v = (n: string) => read(n).trim();
  const hsl = (n: string, alpha?: string) => { const t = v(n); return t ? (alpha ? `hsl(${t} / ${alpha})` : `hsl(${t})`) : ""; };
  const accent = hsl("--primary");
  const sans = v("--app-font-sans");
  const decls: [string, string][] = [
    ["--cove-fg", hsl("--foreground")],
    ["--cove-muted", hsl("--muted-foreground")],
    ["--cove-line", hsl("--border")],
    ["--cove-field", hsl("--background", dark ? ".5" : ".65")],
    ["--cove-panel", hsl("--secondary", ".85")],
    ["--cove-accent", accent],
    ["--cove-accent-h", accent ? `color-mix(in srgb, ${accent} 82%, ${dark ? "white" : "black"})` : ""],
    ["--cove-accent-soft", hsl("--primary", ".12")],
    ["--cove-on-accent", hsl("--primary-foreground")],
    ["--cove-ring", hsl("--ring", ".3")],
    ["--cove-danger", hsl("--destructive")],
    ["--cove-danger-soft", hsl("--destructive", ".1")],
    ["--cove-ok", dark ? "hsl(158 55% 52%)" : "hsl(158 62% 36%)"],
    ["--cove-font", sans],
    ["--cove-mono", v("--app-font-mono")],
    ["color-scheme", dark ? "dark" : "light"],
  ];
  const body = decls.filter(([, val]) => val).map(([k, val]) => `${k}:${val};`).join("");
  return `${googleFontImport(sans)}:root{${body}}`;
}

/** The host page's current colours, read live from <html> (AppearanceProvider writes them there). */
export function hostTokenCss(): string {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  return frameTokenCss((n) => cs.getPropertyValue(n), root.classList.contains("dark"));
}

/** Writes (or updates) <style id="cove-tokens"> in the frame; a no-op when nothing changed. */
export function syncFrameTokens(doc: Document, css: string): void {
  let el = doc.getElementById("cove-tokens") as HTMLStyleElement | null;
  if (!el) {
    el = doc.createElement("style");
    el.id = "cove-tokens";
    (doc.head ?? doc.documentElement).appendChild(el);
  }
  if (el.textContent !== css) el.textContent = css;
}

/*
 * One shared answer to "did the site actually give us the page?". Used by the quick text fetch
 * (link health) and by the headless browser (screenshots), so both agree on what a bot-check or
 * error page looks like.
 */
import { isPublicHttpUrl } from "./urls";

/**
 * May the headless browser load this sub-request? data:/blob:/about: stay inside the page;
 * http(s) must be a public address; every other scheme (file:, chrome:, ftp: ...) is refused.
 */
export function allowBrowserRequest(url: string): boolean {
  if (url.startsWith("data:") || url.startsWith("blob:") || url.startsWith("about:")) return true;
  return isPublicHttpUrl(url);
}

const CHALLENGE_MARKERS = [
  "just a moment...",
  "attention required! | cloudflare",
  "cf-browser-verification",
  "challenge-platform",
  "verify you are human",
  "are you a robot",
  "captcha",
  "access denied",
  "request blocked",
  "pardon our interruption",
];

/** Below this much readable text, a page that mentions a bot-check is treated as the bot-check itself. */
const CHALLENGE_MAX_TEXT = 800;

/**
 * True when the HTML looks like a "verify you are human" / access-denied page. Long pages that
 * merely mention "captcha" somewhere are not treated as challenges.
 */
export function isChallengePage(html: string, textLength: number): boolean {
  if (textLength >= CHALLENGE_MAX_TEXT) return false;
  const h = html.slice(0, 200_000).toLowerCase();
  return CHALLENGE_MARKERS.some((m) => h.includes(m));
}

export type CaptureFailure = "not_public" | "no_browser" | "unreachable" | "timeout" | "blocked" | "http_error" | "blank";

export interface LoadedPage {
  /** HTTP status of the main document as the browser received it. */
  status: number;
  html: string;
  /** Length of the visible text. */
  textLength: number;
  /** Images, SVGs, canvases, videos, frames and CSS background images on the page. */
  mediaCount: number;
}

/** Decide whether a page the browser loaded is worth saving as a picture. null = it is. */
export function judgeLoadedPage(p: LoadedPage): { reason: CaptureFailure; status?: number } | null {
  if (p.status === 401 || p.status === 403 || p.status === 407 || p.status === 429) return { reason: "blocked", status: p.status };
  if (p.status >= 400) return { reason: "http_error", status: p.status };
  if (isChallengePage(p.html, p.textLength)) return { reason: "blocked", status: p.status };
  if (p.textLength < 20 && p.mediaCount === 0) return { reason: "blank", status: p.status };
  return null;
}

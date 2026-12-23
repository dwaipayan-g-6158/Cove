import { parse } from "node-html-parser";
import { isPublicHttpUrl, domainOf } from "./urls";
import { fetchPublic, NotPublicError } from "./safeFetch";
import { isChallengePage } from "./pageCheck";
import type { ThemeColorEntry } from "./color";

export const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";
const MAX_HTML_BYTES = 1_500_000;

export type HealthStatus = "ok" | "redirected" | "broken" | "blocked" | "unreadable" | "timeout";

export interface PageMeta {
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  faviconUrl: string | null;
  siteName: string | null;
  keywords: string[];
  ogType: string | null;
  text: string;
  /** <meta name="theme-color"> values as written by the site (untrusted; parse before use). */
  themeColors: ThemeColorEntry[];
  /** <meta name="color-scheme"> as written by the site. */
  colorScheme: string | null;
}

export interface FetchResult {
  requestedUrl: string;
  finalUrl: string;
  httpStatus: number | null;
  contentType: string | null;
  html: string | null;
  error: string | null;
  timedOut: boolean;
}

export async function fetchPage(url: string, timeoutMs = 12000): Promise<FetchResult> {
  const base: FetchResult = {
    requestedUrl: url,
    finalUrl: url,
    httpStatus: null,
    contentType: null,
    html: null,
    error: null,
    timedOut: false,
  };
  if (!isPublicHttpUrl(url)) return { ...base, error: "Address is not on the public internet" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Every redirect hop is checked, so a public link can't bounce Cove onto a private address.
    const { res, url: finalUrl } = await fetchPublic(url, {
      signal: controller.signal,
      headers: {
        "user-agent": BROWSER_UA,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
      },
    });
    const contentType = res.headers.get("content-type");
    let html: string | null = null;
    if (contentType && /html|xml/i.test(contentType) && res.body) {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (size < MAX_HTML_BYTES) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        chunks.push(value);
        size += value.length;
      }
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
      html = Buffer.concat(chunks).toString("utf8");
    } else {
      try {
        await res.body?.cancel();
      } catch {
        /* ignore */
      }
    }
    return { ...base, finalUrl, httpStatus: res.status, contentType, html };
  } catch (err) {
    if (err instanceof NotPublicError) return { ...base, error: "Address is not on the public internet" };
    const e = err as { name?: string; message?: string; cause?: { code?: string; message?: string } };
    if (e.name === "AbortError") return { ...base, timedOut: true, error: "timeout" };
    const code = e.cause?.code ?? "";
    return { ...base, error: code || e.cause?.message || e.message || "network error" };
  } finally {
    clearTimeout(timer);
  }
}

function abs(href: string | undefined | null, baseUrl: string): string | null {
  if (!href) return null;
  try {
    const u = new URL(href.trim(), baseUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

function clean(s: string | undefined | null, max = 400): string | null {
  if (!s) return null;
  const t = s.replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function parseMeta(html: string, pageUrl: string): PageMeta {
  const root = parse(html, { blockTextElements: { script: false, style: false, noscript: false, pre: true } });
  const meta = (sel: string[]): string | null => {
    for (const s of sel) {
      const el = root.querySelector(s);
      const v = el?.getAttribute("content");
      if (v && v.trim()) return v;
    }
    return null;
  };
  const title =
    clean(meta(['meta[property="og:title"]', 'meta[name="twitter:title"]']), 200) ??
    clean(root.querySelector("title")?.text, 200);
  const description = clean(
    meta(['meta[property="og:description"]', 'meta[name="description"]', 'meta[name="twitter:description"]']),
    400,
  );
  const imageUrl = abs(
    meta([
      'meta[property="og:image:secure_url"]',
      'meta[property="og:image"]',
      'meta[name="og:image"]',
      'meta[name="twitter:image"]',
      'meta[name="twitter:image:src"]',
      'meta[property="twitter:image"]',
    ]),
    pageUrl,
  );
  const iconEl =
    root.querySelector('link[rel="apple-touch-icon"]') ??
    root.querySelector('link[rel="apple-touch-icon-precomposed"]') ??
    root.querySelector('link[rel="icon"][sizes]') ??
    root.querySelector('link[rel="icon"]') ??
    root.querySelector('link[rel="shortcut icon"]');
  const faviconUrl = abs(iconEl?.getAttribute("href"), pageUrl);
  const siteName = clean(meta(['meta[property="og:site_name"]', 'meta[name="application-name"]']), 80);
  const keywords = (meta(['meta[name="keywords"]']) ?? "")
    .split(",")
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k && k.length <= 30)
    .slice(0, 12);
  const ogType = meta(['meta[property="og:type"]']);
  const body = root.querySelector("main") ?? root.querySelector("article") ?? root.querySelector("body");
  const text = (body?.text ?? "").replace(/\s+/g, " ").trim().slice(0, 4000);
  const themeColors = root
    .querySelectorAll('meta[name="theme-color"]')
    .slice(0, 8)
    .map((el) => ({ content: (el.getAttribute("content") ?? "").slice(0, 64), media: el.getAttribute("media")?.slice(0, 120) ?? null }))
    .filter((e) => e.content.trim());
  const colorScheme = meta(['meta[name="color-scheme"]'])?.slice(0, 40) ?? null;
  return { title, description, imageUrl, faviconUrl, siteName, keywords, ogType, text, themeColors, colorScheme };
}

const WALL_MARKERS = ["subscribe to continue", "sign in to continue", "log in to continue", "create an account to read", "paywall"];

export interface HealthVerdict {
  status: HealthStatus;
  note: string;
}

function samePage(a: string, b: string): boolean {
  try {
    const ua = new URL(a);
    const ub = new URL(b);
    const ha = ua.hostname.replace(/^www\./, "");
    const hb = ub.hostname.replace(/^www\./, "");
    const pa = ua.pathname.replace(/\/+$/, "") || "/";
    const pb = ub.pathname.replace(/\/+$/, "") || "/";
    return ha === hb && pa === pb;
  } catch {
    return a === b;
  }
}

/** Honest, plain-language classification of what happened when Cove tried to read the link. */
export function classify(result: FetchResult, meta: PageMeta | null): HealthVerdict {
  if (result.timedOut) {
    return { status: "timeout", note: "The site took too long to answer. It may be slow or temporarily down." };
  }
  if (result.error) {
    const e = result.error;
    if (/ENOTFOUND|EAI_AGAIN/i.test(e))
      return { status: "broken", note: `The domain ${domainOf(result.requestedUrl)} no longer resolves. The site appears to be gone.` };
    if (/ECONNREFUSED/i.test(e)) return { status: "broken", note: "The server refused the connection." };
    if (/CERT|SSL|TLS|LEAF_SIGNATURE/i.test(e))
      return { status: "broken", note: "The site's security certificate is invalid or expired, so browsers will warn before opening it." };
    if (/public internet/i.test(e)) return { status: "unreadable", note: "This address points to a private or local network, so Cove can't check it." };
    // Anything else may be Cove's own limit or a passing fault, so it is not proof that the link is dead.
    return { status: "unreadable", note: `Cove couldn't read this page (${e}). It may still open in your browser.` };
  }
  const code = result.httpStatus ?? 0;
  const html = (result.html ?? "").slice(0, 200_000).toLowerCase();
  if (code === 404 || code === 410)
    return { status: "broken", note: code === 410 ? "The page was permanently removed (410)." : "The page no longer exists (404 Not Found)." };
  if (code === 401) return { status: "blocked", note: "The page needs you to sign in (401). It may still open fine in your own browser." };
  if (code === 403 || code === 429 || (code >= 200 && code < 300 && isChallengePage(html, meta?.text.length ?? 0))) {
    return {
      status: "blocked",
      note:
        code === 429
          ? "The site is rate-limiting automated visitors (429). It will usually still open in your browser."
          : "The site blocks automated readers (bot protection). It likely still opens in your browser, but Cove can't read it.",
    };
  }
  if (code >= 500) return { status: "broken", note: `The site's server is failing (${code}). This can be temporary; recheck later.` };
  if (code >= 400) return { status: "broken", note: `The site answered with an error (${code}).` };
  const ct = result.contentType ?? "";
  if (code >= 200 && code < 300 && !/html|xml/i.test(ct)) {
    if (/pdf/i.test(ct)) return { status: "ok", note: "A PDF document. It opens, but there's no page preview to read." };
    if (/image|video|audio/i.test(ct)) return { status: "ok", note: "A media file rather than a web page." };
    return { status: "unreadable", note: `The link returns a ${ct || "non-web"} file instead of a page.` };
  }
  if (!samePage(result.requestedUrl, result.finalUrl)) {
    const fromHost = domainOf(result.requestedUrl);
    const toHost = domainOf(result.finalUrl);
    return {
      status: "redirected",
      note:
        fromHost !== toHost
          ? `The link now forwards to ${toHost}. Consider updating it to the new address.`
          : "The page has moved to a new address on the same site. Consider updating the link.",
    };
  }
  if (meta) {
    if (WALL_MARKERS.some((m) => html.includes(m)) && meta.text.length < 1500) {
      return { status: "unreadable", note: "The page loads but its content sits behind a login or paywall." };
    }
    if (!meta.title && meta.text.length < 80) {
      return {
        status: "unreadable",
        note: "The page loads but shows no readable content to Cove. It is probably built entirely with scripts.",
      };
    }
  }
  return { status: "ok", note: "The page loads normally." };
}

import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import type { Browser, HTTPRequest } from "puppeteer-core";
import { deleteObject, readObject, saveObject } from "./localStorage";
import { isPublicHttpUrl } from "./urls";
import { fetchPublic } from "./safeFetch";
import { allowBrowserRequest, judgeLoadedPage, type CaptureFailure } from "./pageCheck";
import type { PageStyleInput, ThemeColorEntry } from "./color";
import { cleanLayout, PROBE_LAYOUT, type SiteLayoutData } from "./layout";
import { logger } from "./logger";
import { DeadlineError, withDeadline } from "./deadline";
import { createSlots } from "./slots";

// Thumbnails are stored as objects named thumbs/<uuid>.<ext> (Stratus on Catalyst, memory with the
// in-memory store, <STORAGE_DIR> when no Data Store is active) and are served by GET /api/thumbnails/:key.
// Keys are unguessable UUIDs.

const MAX_IMAGE_BYTES = 6_000_000;

function objectName(key: string): string {
  return `thumbs/${key}`;
}

export function thumbnailPublicUrl(key: string): string {
  return `/api/thumbnails/${key}`;
}

export function keyFromThumbnailUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/\/api\/thumbnails\/([A-Za-z0-9-]+\.(?:jpg|png|webp|gif|avif|svg))$/);
  return m ? m[1]! : null;
}

const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

export async function storeImage(buf: Buffer, contentType: string): Promise<string> {
  const ext = EXT_BY_TYPE[contentType.split(";")[0]!.trim().toLowerCase()] ?? "jpg";
  const key = `${randomUUID()}.${ext}`;
  await saveObject(objectName(key), buf);
  return key;
}

export async function deleteImage(key: string | null): Promise<void> {
  if (!key) return;
  try {
    await deleteObject(objectName(key));
  } catch (err) {
    logger.warn({ err, key }, "Failed to delete thumbnail");
  }
}

const TYPE_BY_EXT: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif" };

// Small in-memory LRU so popular thumbnails don't round-trip to storage on every view.
const CACHE_MAX_BYTES = 64 * 1024 * 1024;
const cache = new Map<string, Buffer>();
let cacheBytes = 0;
function cacheGet(key: string): Buffer | undefined {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
  }
  return hit;
}
function cachePut(key: string, buf: Buffer): void {
  if (buf.length > CACHE_MAX_BYTES / 8) return;
  cache.set(key, buf);
  cacheBytes += buf.length;
  for (const [k, v] of cache) {
    if (cacheBytes <= CACHE_MAX_BYTES) break;
    cache.delete(k);
    cacheBytes -= v.length;
  }
}

export async function readImage(key: string): Promise<{ buf: Buffer; contentType: string } | null> {
  const m = /^[A-Za-z0-9-]+\.(jpg|png|webp|gif|avif)$/.exec(key);
  if (!m) return null;
  const contentType = TYPE_BY_EXT[m[1]!]!;
  const cached = cacheGet(key);
  if (cached) return { buf: cached, contentType };
  const buf = await readObject(objectName(key));
  if (!buf) return null;
  cachePut(key, buf);
  return { buf, contentType };
}

/** Download a remote preview image (og:image). Returns null when it isn't a usable image. */
export async function downloadImage(url: string, opts: { minBytes?: number } = {}): Promise<{ buf: Buffer; contentType: string } | null> {
  if (!isPublicHttpUrl(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    // Redirects are followed hop by hop and each hop must be a public address.
    const { res } = await fetchPublic(url, {
      signal: controller.signal,
      headers: {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
        accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8",
      },
    });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") ?? "").toLowerCase();
    if (!ct.startsWith("image/") || ct.includes("svg") || ct.includes("icon")) return null;
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_IMAGE_BYTES) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < (opts.minBytes ?? 2000) || buf.length > MAX_IMAGE_BYTES) return null; // tiny images are usually tracking pixels / logos
    return { buf, contentType: ct.split(";")[0]! };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- screenshots

let chromiumPath: string | null | undefined;
function findChromium(): string | null {
  if (chromiumPath !== undefined) return chromiumPath;
  const fromEnv = process.env.CHROMIUM_PATH;
  if (fromEnv) return (chromiumPath = fromEnv);
  if (process.platform === "win32") {
    const roots = [process.env["PROGRAMFILES"], process.env["PROGRAMFILES(X86)"], process.env["LOCALAPPDATA"]].filter(Boolean) as string[];
    const rel = ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe", "Chromium\\Application\\chrome.exe"];
    for (const root of roots) {
      for (const r of rel) {
        const p = path.join(root, r);
        if (existsSync(p)) return (chromiumPath = p);
      }
    }
  } else {
    for (const bin of ["chromium", "chromium-browser", "google-chrome"]) {
      try {
        const p = execSync(`command -v ${bin}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
        if (p) return (chromiumPath = p);
      } catch {
        /* not found */
      }
    }
  }
  logger.warn("No Chromium found; screenshots disabled (thumbnails fall back to preview images and favicons)");
  return (chromiumPath = null);
}

let browserPromise: Promise<Browser> | null = null;
const MAX_CONCURRENT_SHOTS = 2;
const shots = createSlots(MAX_CONCURRENT_SHOTS);

// Every remote-browser step has a deadline, so a wedged SmartBrowz session can't hold a capture slot
// (and with it the enrichment queue) for minutes. The whole capture stays well under AppSail's ~30 s
// request limit.
const CONNECT_DEADLINE_MS = 8_000;
const NEW_PAGE_DEADLINE_MS = 5_000;
const CLOSE_DEADLINE_MS = 3_000;
const PROTOCOL_TIMEOUT_MS = 15_000;
export const CAPTURE_DEADLINE_MS = 18_000;

/**
 * Let go of a browser. A remote one (SmartBrowz) is only disconnected from, and that leaves its pages open on the far side, so the
 * pages we know of are closed first, each within the close deadline. Best effort: a wedged connection must not hold anything up.
 */
export async function closeBrowser(b: Browser): Promise<void> {
  try {
    if (!process.env.BROWSER_WS_ENDPOINT?.trim()) {
      await b.close();
      return;
    }
    const pages = await withDeadline(b.pages(), CLOSE_DEADLINE_MS, "list pages").catch(() => []);
    await Promise.allSettled(pages.map((p) => withDeadline(p.close(), CLOSE_DEADLINE_MS, "close page")));
    await b.disconnect();
  } catch {
    /* already gone */
  }
}

/** Forget a wedged browser so the next capture connects afresh. Only `b` itself: a newer connection another capture opened since is left alone. */
function dropBrowser(b: Browser): void {
  const p = browserPromise;
  if (p) void p.then((cur) => { if (cur === b && browserPromise === p) browserPromise = null; }, () => undefined);
  closeBrowser(b);
}

async function getBrowser(): Promise<Browser | null> {
  // A remote headless browser (e.g. Catalyst SmartBrowz) for hosts with no local Chrome, like AppSail.
  const wsEndpoint = process.env.BROWSER_WS_ENDPOINT?.trim();
  const exe = wsEndpoint ? null : findChromium();
  if (!wsEndpoint && !exe) return null;
  // Import first: the check below and the assignment must run in one tick, or two captures starting together each open a browser and the first is orphaned.
  const puppeteer = await import("puppeteer-core");
  if (!browserPromise) {
    const p: Promise<Browser> = withDeadline(
      wsEndpoint
        ? puppeteer.connect({ browserWSEndpoint: wsEndpoint, protocolTimeout: PROTOCOL_TIMEOUT_MS })
        : puppeteer.launch({
            executablePath: exe!,
            headless: true,
            protocolTimeout: PROTOCOL_TIMEOUT_MS,
            args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--hide-scrollbars", "--mute-audio"],
          }),
      CONNECT_DEADLINE_MS,
      "browser connect",
      { onLate: closeBrowser },
    )
      .then((b) => {
        b.on("disconnected", () => {
          if (browserPromise === p) browserPromise = null;
        });
        return b;
      })
      .catch((err) => {
        if (browserPromise === p) browserPromise = null;
        throw err;
      });
    browserPromise = p;
  }
  return browserPromise;
}

export type ScreenshotResult =
  | { ok: true; buf: Buffer; style: PageStyleInput; layout: SiteLayoutData | null }
  | { ok: false; reason: CaptureFailure; status?: number };

interface PageProbe {
  html: string;
  textLength: number;
  mediaCount: number;
  background: string[];
  themeColors: ThemeColorEntry[];
  colorScheme: string | null;
}

/**
 * Runs inside the page. Kept as a plain-JS string because the server has no DOM types and the
 * bundler must not rewrite it. Everything it returns comes from the site, so cleanProbe re-checks
 * types and sizes before anything is used.
 */
const PROBE_PAGE = `(() => {
  const isClear = (c) => !c || c === "transparent" || (c.startsWith("rgba(") && c.endsWith(", 0)"));
  const bgAt = (x, y) => {
    let el = document.elementFromPoint(x, y);
    while (el) {
      const c = getComputedStyle(el).backgroundColor;
      if (!isClear(c)) return c;
      el = el.parentElement;
    }
    return "rgb(255, 255, 255)";
  };
  const w = window.innerWidth, h = window.innerHeight, background = [];
  for (const fy of [0.15, 0.5, 0.85]) for (const fx of [0.15, 0.5, 0.85]) background.push(bgAt(w * fx, h * fy));
  const themeColors = Array.from(document.querySelectorAll('meta[name="theme-color"]')).slice(0, 8)
    .map((m) => ({ content: (m.getAttribute("content") || "").slice(0, 64), media: (m.getAttribute("media") || "").slice(0, 120) || null }));
  const scheme = document.querySelector('meta[name="color-scheme"]');
  return {
    html: document.documentElement.outerHTML.slice(0, 200000),
    textLength: ((document.body && document.body.innerText) || "").trim().length,
    mediaCount: document.querySelectorAll("img, svg, canvas, video, iframe, picture, object, embed").length,
    background,
    themeColors,
    colorScheme: scheme ? (scheme.getAttribute("content") || "").slice(0, 40) || null : null,
  };
})()`;

/** Same background sampling as PROBE_PAGE, run again after forcing light or dark mode. */
const SAMPLE_BACKGROUND = `(() => {
  const isClear = (c) => !c || c === "transparent" || (c.startsWith("rgba(") && c.endsWith(", 0)"));
  const bgAt = (x, y) => {
    let el = document.elementFromPoint(x, y);
    while (el) {
      const c = getComputedStyle(el).backgroundColor;
      if (!isClear(c)) return c;
      el = el.parentElement;
    }
    return "rgb(255, 255, 255)";
  };
  const w = window.innerWidth, h = window.innerHeight, out = [];
  for (const fy of [0.15, 0.5, 0.85]) for (const fx of [0.15, 0.5, 0.85]) out.push(bgAt(w * fx, h * fy));
  return out;
})()`;

const cleanSamples = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.slice(0, 16).map((v) => (typeof v === "string" ? v.slice(0, 64) : "")) : [];

type ColorSchemeValue = "light" | "dark";

/**
 * Samples the page's background in forced light and forced dark mode, so a site that follows the
 * viewer's theme isn't recorded as "a dark site" just because the server's OS is in dark mode.
 * Runs after the screenshot, which keeps the browser's normal mode. Best effort: null on failure.
 */
async function sampleSchemes(page: import("puppeteer-core").Page): Promise<{ light: string[]; dark: string[] } | null> {
  try {
    const at = async (value: ColorSchemeValue) => {
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value }]);
      await new Promise((r) => setTimeout(r, 250));
      return cleanSamples(await page.evaluate(SAMPLE_BACKGROUND));
    };
    const light = await at("light");
    const dark = await at("dark");
    return light.length && dark.length ? { light, dark } : null;
  } catch {
    return null;
  }
}

function cleanProbe(raw: unknown): PageProbe {
  const p = (raw ?? {}) as Partial<Record<keyof PageProbe, unknown>>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return {
    html: str(p.html, 200_000),
    textLength: num(p.textLength),
    mediaCount: num(p.mediaCount),
    background: Array.isArray(p.background) ? p.background.slice(0, 16).map((v) => str(v, 64)) : [],
    themeColors: Array.isArray(p.themeColors)
      ? p.themeColors.slice(0, 8).map((e) => {
          const o = (e ?? {}) as { content?: unknown; media?: unknown };
          return { content: str(o.content, 64), media: typeof o.media === "string" ? o.media.slice(0, 120) : null };
        })
      : [],
    colorScheme: typeof p.colorScheme === "string" ? p.colorScheme.slice(0, 40) : null,
  };
}

/**
 * Real screenshot of the page (1280x800 viewport, saved at 640x400), plus what the rendered page
 * says about its colours. Refuses to save error pages, bot checks, blank pages and anything that
 * tries to reach a private address.
 */
export async function screenshot(url: string, opts: { signal?: AbortSignal } = {}): Promise<ScreenshotResult> {
  if (!isPublicHttpUrl(url)) return { ok: false, reason: "not_public" };
  // A caller that gives up while still queued for a slot (the manual "Capture page" route does, at its deadline) must not
  // leave a capture behind that runs later with nobody listening.
  if (!(await shots.acquire(opts.signal))) return { ok: false, reason: "timeout" };
  try {
    // A capture that runs past its deadline frees the slot. The shared connection stays: a slow site is not a wedged browser,
    // and the other capture may be using it. A connection that cannot even open a page is dropped (below), and the abandoned
    // capture closes its own page when its last call settles (every call is bounded by protocolTimeout).
    return await withDeadline(capture(url), CAPTURE_DEADLINE_MS, "page capture");
  } catch (err) {
    logger.warn({ err: (err as Error).message, url }, "Screenshot failed");
    return { ok: false, reason: err instanceof DeadlineError ? "timeout" : "unreachable" };
  } finally {
    shots.release();
  }
}

async function capture(url: string): Promise<ScreenshotResult> {
  const browser = await getBrowser();
  if (!browser) return { ok: false, reason: "no_browser" };
  const page = await withDeadline(browser.newPage(), NEW_PAGE_DEADLINE_MS, "new page", {
    onTimeout: () => dropBrowser(browser),
    onLate: (p) => void p.close().catch(() => undefined),
  });
  let navBlocked = false;
  try {
    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 0.5 });
    await page.setUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
    );
    // Service workers would answer requests without passing through the check below.
    await page.setBypassServiceWorker(true);
    await page.setRequestInterception(true);
    page.on("request", (req: HTTPRequest) => {
      if (req.isInterceptResolutionHandled()) return;
      if (allowBrowserRequest(req.url())) {
        void req.continue().catch(() => undefined);
        return;
      }
      if (req.isNavigationRequest() && req.frame() === page.mainFrame()) navBlocked = true;
      void req.abort("blockedbyclient").catch(() => undefined);
    });

    let response;
    try {
      response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 10000 });
    } catch (err) {
      if (navBlocked) return { ok: false, reason: "not_public" };
      return { ok: false, reason: (err as Error).name === "TimeoutError" ? "timeout" : "unreachable" };
    }
    if (navBlocked) return { ok: false, reason: "not_public" };
    if (!response) return { ok: false, reason: "unreachable" };
    // Let late content settle; a page that never goes quiet is still worth a picture.
    await page.waitForNetworkIdle({ idleTime: 500, concurrency: 2, timeout: 3000 }).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 600));
    if (navBlocked) return { ok: false, reason: "not_public" };
    if (page.url().startsWith("chrome-error://")) return { ok: false, reason: "unreachable" };

    const probe = cleanProbe(await page.evaluate(PROBE_PAGE));
    const verdict = judgeLoadedPage({ status: response.status(), html: probe.html, textLength: probe.textLength, mediaCount: probe.mediaCount });
    if (verdict) return { ok: false, ...verdict };

    const shot = await page.screenshot({ type: "jpeg", quality: 72 });
    const buf = Buffer.from(shot);
    if (buf.length <= 3000) return { ok: false, reason: "blank" };
    // Layout is read before the forced light/dark sampling, in the page's normal mode.
    const layout = cleanLayout(await page.evaluate(PROBE_LAYOUT).catch(() => null));
    const schemeBackgrounds = await sampleSchemes(page);
    return {
      ok: true,
      buf,
      layout,
      style: { themeColors: probe.themeColors, colorScheme: probe.colorScheme, background: probe.background, schemeBackgrounds },
    };
  } finally {
    await withDeadline(page.close(), CLOSE_DEADLINE_MS, "close page").catch(() => undefined);
  }
}

/**
 * `screenshot` for a caller that stops waiting after `ms` (the manual "Capture page" route). When the time is up the capture is
 * dropped if it is still queued for a slot, so it cannot run later with nobody listening. Rejects with a DeadlineError.
 */
export function captureWithin(url: string, ms: number): Promise<ScreenshotResult> {
  const giveUp = new AbortController();
  return withDeadline(screenshot(url, { signal: giveUp.signal }), ms, "capture", { onTimeout: () => giveUp.abort() });
}

/** Plain-language reason a capture didn't save, for the "Capture page" option. */
export function captureFailureMessage(reason: CaptureFailure, status?: number): string {
  switch (reason) {
    case "not_public":
      return "This page points to a private or local network address, so Cove won't capture it.";
    case "no_browser":
      return "Page capture needs a browser on the server. Set BROWSER_WS_ENDPOINT (e.g. Catalyst SmartBrowz) or CHROMIUM_PATH, then try again.";
    case "timeout":
      return "The page took too long to load, so nothing was saved. Try again later, or use an image link or upload.";
    case "blocked":
      return `The site blocked Cove or showed a "verify you are human" check${status ? ` (${status})` : ""}, so nothing was saved. Try an image link or upload instead.`;
    case "http_error":
      return `The site answered with an error${status ? ` (${status})` : ""}, so nothing was saved.`;
    case "blank":
      return "The page loaded blank, so nothing was saved. Try again later, or use an image link or upload.";
    case "unreachable":
    default:
      return "Cove couldn't open this page. The site may be down or the address may be wrong.";
  }
}

import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { Browser } from "puppeteer-core";
import { objectStorageClient } from "./objectStorage";
import { isPublicHttpUrl } from "./urls";
import { logger } from "./logger";

// Thumbnails live in App Storage under <PRIVATE_OBJECT_DIR>/thumbs/<uuid>.<ext>
// and are served by GET /api/thumbnails/:key. Keys are unguessable UUIDs.

const MAX_IMAGE_BYTES = 6_000_000;

function bucketAndPrefix(): { bucket: string; prefix: string } {
  const dir = process.env.PRIVATE_OBJECT_DIR;
  if (!dir) throw new Error("PRIVATE_OBJECT_DIR is not set; object storage is not provisioned");
  const parts = dir.replace(/^\/+/, "").split("/");
  const bucket = parts.shift()!;
  return { bucket, prefix: parts.join("/") };
}

function objectName(key: string): { bucket: string; name: string } {
  const { bucket, prefix } = bucketAndPrefix();
  return { bucket, name: `${prefix ? `${prefix}/` : ""}thumbs/${key}` };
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
  const { bucket, name } = objectName(key);
  await objectStorageClient
    .bucket(bucket)
    .file(name)
    .save(buf, { contentType, resumable: false, metadata: { cacheControl: "public, max-age=31536000, immutable" } });
  return key;
}

export async function deleteImage(key: string | null): Promise<void> {
  if (!key) return;
  try {
    const { bucket, name } = objectName(key);
    await objectStorageClient.bucket(bucket).file(name).delete({ ignoreNotFound: true });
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
  const { bucket, name } = objectName(key);
  try {
    const [buf] = await objectStorageClient.bucket(bucket).file(name).download();
    cachePut(key, buf);
    return { buf, contentType };
  } catch (err) {
    if ((err as { code?: number }).code === 404) return null;
    throw err;
  }
}

/** Download a remote preview image (og:image). Returns null when it isn't a usable image. */
export async function downloadImage(url: string, opts: { minBytes?: number } = {}): Promise<{ buf: Buffer; contentType: string } | null> {
  if (!isPublicHttpUrl(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, {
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
  for (const bin of ["chromium", "chromium-browser", "google-chrome"]) {
    try {
      const p = execSync(`command -v ${bin}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
      if (p) return (chromiumPath = p);
    } catch {
      /* not found */
    }
  }
  logger.warn("No Chromium found; screenshots disabled (thumbnails fall back to preview images and favicons)");
  return (chromiumPath = null);
}

let browserPromise: Promise<Browser> | null = null;
let activeShots = 0;
const waiters: Array<() => void> = [];
const MAX_CONCURRENT_SHOTS = 2;

async function getBrowser(): Promise<Browser | null> {
  const exe = findChromium();
  if (!exe) return null;
  if (!browserPromise) {
    const puppeteer = await import("puppeteer-core");
    browserPromise = puppeteer
      .launch({
        executablePath: exe,
        headless: true,
        args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--hide-scrollbars", "--mute-audio"],
      })
      .then((b) => {
        b.on("disconnected", () => {
          browserPromise = null;
        });
        return b;
      })
      .catch((err) => {
        browserPromise = null;
        throw err;
      });
  }
  return browserPromise;
}

async function acquire(): Promise<void> {
  if (activeShots < MAX_CONCURRENT_SHOTS) {
    activeShots++;
    return;
  }
  await new Promise<void>((resolve) => waiters.push(resolve));
  activeShots++;
}
function release(): void {
  activeShots--;
  waiters.shift()?.();
}

/** Real screenshot of the page (1280x800 viewport, saved at 640x400). */
export async function screenshot(url: string): Promise<Buffer | null> {
  if (!isPublicHttpUrl(url)) return null;
  await acquire();
  try {
    const browser = await getBrowser();
    if (!browser) return null;
    const page = await browser.newPage();
    try {
      await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 0.5 });
      await page.setUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
      );
      await page.goto(url, { waitUntil: "networkidle2", timeout: 20000 }).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 600));
      const shot = await page.screenshot({ type: "jpeg", quality: 72 });
      const buf = Buffer.from(shot);
      return buf.length > 3000 ? buf : null;
    } finally {
      await page.close().catch(() => undefined);
    }
  } catch (err) {
    logger.warn({ err: (err as Error).message, url }, "Screenshot failed");
    return null;
  } finally {
    release();
  }
}

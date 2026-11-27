import { and, eq, inArray, sql } from "drizzle-orm";
import { db, dialsTable, type Dial } from "@workspace/db";
import { classify, fetchPage, parseMeta, type PageMeta } from "./fetchPage";
import { downloadImage, screenshot, storeImage, thumbnailPublicUrl } from "./thumbnails";
import { tagLinks, type TagInput, type TagOutput } from "./tagging";
import { bumpJob, createRunner } from "./jobs";
import { domainOf } from "./urls";
import { logger } from "./logger";

export interface EnrichOptions {
  metadata?: boolean; // refresh title/description/favicon
  thumbnail?: boolean; // derive a thumbnail if missing
  forceThumbnail?: boolean; // recapture even if one exists
  screenshotFirst?: boolean; // prefer a real screenshot over the site's preview image
  tags?: boolean; // generate tags/category/content type
  health?: boolean; // store the link-health verdict (default true)
}

const FULL: EnrichOptions = { metadata: true, thumbnail: true, tags: true, health: true };

const enrichRunner = createRunner(4);
const healthRunner = createRunner(8);

export function faviconFallback(domain: string): string {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;
}

// ---------------------------------------------------------------- tag micro-batcher
// Collects tagging requests for ~1.5s (or 15 items) so imports use one AI call per batch.

type TagRequest = { userId: string; input: TagInput; resolve: (t: TagOutput) => void };
let tagBuffer: TagRequest[] = [];
let tagTimer: NodeJS.Timeout | null = null;

async function knownTagsFor(userId: string): Promise<string[]> {
  const rows = await db.execute<{ tag: string }>(sql`
    SELECT t AS tag FROM dials, unnest(tags) AS t WHERE user_id = ${userId}
    GROUP BY t ORDER BY count(*) DESC LIMIT 80
  `);
  return rows.rows.map((r) => r.tag);
}

async function flushTags(): Promise<void> {
  tagTimer = null;
  const batch = tagBuffer;
  tagBuffer = [];
  const byUser = new Map<string, TagRequest[]>();
  for (const r of batch) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
  for (const [userId, reqs] of byUser) {
    const known = await knownTagsFor(userId).catch(() => []);
    const out = await tagLinks(
      reqs.map((r) => r.input),
      known,
    );
    reqs.forEach((r, i) => r.resolve(out[i]!));
  }
}

function requestTags(userId: string, input: TagInput): Promise<TagOutput> {
  return new Promise((resolve) => {
    tagBuffer.push({ userId, input, resolve });
    if (tagBuffer.length >= 15) {
      if (tagTimer) clearTimeout(tagTimer);
      void flushTags();
    } else if (!tagTimer) {
      tagTimer = setTimeout(() => void flushTags(), 1500);
    }
  });
}

// ---------------------------------------------------------------- core

async function deriveThumbnail(
  dial: Dial,
  meta: PageMeta | null,
  pageReachable: boolean,
  screenshotFirst: boolean,
): Promise<{ thumbnailUrl: string | null; thumbnailSource: "og" | "screenshot" | "favicon" | "none" }> {
  const tryOg = async () => {
    if (!meta?.imageUrl) return null;
    const img = await downloadImage(meta.imageUrl);
    if (!img) return null;
    const key = await storeImage(img.buf, img.contentType);
    return { thumbnailUrl: thumbnailPublicUrl(key), thumbnailSource: "og" as const };
  };
  const tryShot = async () => {
    if (!pageReachable) return null;
    const buf = await screenshot(dial.finalUrl ?? dial.url);
    if (!buf) return null;
    const key = await storeImage(buf, "image/jpeg");
    return { thumbnailUrl: thumbnailPublicUrl(key), thumbnailSource: "screenshot" as const };
  };
  const order = screenshotFirst ? [tryShot, tryOg] : [tryOg, tryShot];
  for (const fn of order) {
    try {
      const got = await fn();
      if (got) return got;
    } catch (err) {
      logger.warn({ err: (err as Error).message, dialId: dial.id }, "Thumbnail step failed");
    }
  }
  return { thumbnailUrl: null, thumbnailSource: "favicon" };
}

/** Fetch the page once and derive everything Cove knows about the link. */
export async function enrichDial(dialId: number, opts: EnrichOptions = FULL): Promise<void> {
  const [dial] = await db.select().from(dialsTable).where(eq(dialsTable.id, dialId));
  if (!dial) return;
  await db.update(dialsTable).set({ enrichmentStatus: "processing" }).where(eq(dialsTable.id, dialId));
  try {
    const result = await fetchPage(dial.url);
    const meta = result.html ? parseMeta(result.html, result.finalUrl) : null;
    const verdict = classify(result, meta);
    const domain = domainOf(dial.url);
    const patch: Partial<Dial> =
      opts.health === false
        ? {}
        : {
            healthStatus: verdict.status,
            healthNote: verdict.note,
            httpStatus: result.httpStatus,
            finalUrl: result.finalUrl !== dial.url ? result.finalUrl : null,
            healthCheckedAt: new Date(),
          };

    if (opts.metadata) {
      if (!dial.titleLocked && meta?.title) patch.title = meta.title;
      if (meta?.description) patch.description = meta.description;
      patch.faviconUrl = meta?.faviconUrl ?? dial.faviconUrl ?? faviconFallback(domain);
      if (meta?.text) patch.pageText = meta.text.slice(0, 2000);
    }
    if (!dial.faviconUrl && !patch.faviconUrl) patch.faviconUrl = faviconFallback(domain);

    if (opts.forceThumbnail || (opts.thumbnail && !dial.thumbnailUrl)) {
      const reachable = verdict.status === "ok" || verdict.status === "redirected" || verdict.status === "unreadable";
      const thumb = await deriveThumbnail({ ...dial, finalUrl: result.finalUrl }, meta, reachable, !!opts.screenshotFirst);
      // Old images are kept in storage on purpose: restore points may still reference them.
      if (thumb.thumbnailUrl || !dial.thumbnailUrl) {
        patch.thumbnailUrl = thumb.thumbnailUrl;
        patch.thumbnailSource = thumb.thumbnailSource;
      }
    }

    if (opts.tags) {
      const tagged = await requestTags(dial.userId, {
        url: dial.url,
        title: (patch.title as string | undefined) ?? dial.title,
        description: (patch.description as string | undefined) ?? dial.description,
        siteName: meta?.siteName ?? null,
        keywords: meta?.keywords ?? [],
        ogType: meta?.ogType ?? null,
        text: meta?.text ?? dial.pageText,
        contentTypeHeader: result.contentType,
      });
      patch.tags = [...new Set([...dial.tags, ...tagged.tags])].slice(0, 8);
      patch.category = tagged.category;
      patch.contentType = tagged.contentType;
    }

    patch.enrichmentStatus = "done";
    await db.update(dialsTable).set(patch).where(eq(dialsTable.id, dialId));
  } catch (err) {
    logger.error({ err, dialId }, "Enrichment failed");
    await db
      .update(dialsTable)
      .set({ enrichmentStatus: "failed", faviconUrl: dial.faviconUrl ?? faviconFallback(domainOf(dial.url)) })
      .where(eq(dialsTable.id, dialId));
    throw err;
  }
}

/** Health only: one fetch, update status fields. */
export async function checkDialHealth(dialId: number): Promise<void> {
  const [dial] = await db.select().from(dialsTable).where(eq(dialsTable.id, dialId));
  if (!dial) return;
  const result = await fetchPage(dial.url);
  const meta = result.html ? parseMeta(result.html, result.finalUrl) : null;
  const verdict = classify(result, meta);
  await db
    .update(dialsTable)
    .set({
      healthStatus: verdict.status,
      healthNote: verdict.note,
      httpStatus: result.httpStatus,
      finalUrl: result.finalUrl !== dial.url ? result.finalUrl : null,
      healthCheckedAt: new Date(),
    })
    .where(eq(dialsTable.id, dialId));
}

export function queueEnrichment(dialIds: number[], opts: EnrichOptions = FULL, jobId?: number): void {
  for (const id of dialIds) {
    enrichRunner.push(async () => {
      let ok = true;
      try {
        await enrichDial(id, opts);
      } catch {
        ok = false;
      }
      if (jobId) await bumpJob(jobId, ok);
    });
  }
}

export function queueHealthChecks(dialIds: number[], jobId?: number): void {
  for (const id of dialIds) {
    healthRunner.push(async () => {
      let ok = true;
      try {
        await checkDialHealth(id);
      } catch (err) {
        ok = false;
        logger.warn({ err, dialId: id }, "Health check failed");
      }
      if (jobId) await bumpJob(jobId, ok);
    });
  }
}

/** On boot, pick up links that were waiting for enrichment when the server stopped. */
export async function resumePendingEnrichment(): Promise<void> {
  const rows = await db
    .select({ id: dialsTable.id })
    .from(dialsTable)
    .where(inArray(dialsTable.enrichmentStatus, ["pending", "processing"]));
  if (rows.length) {
    logger.info({ count: rows.length }, "Resuming pending enrichment");
    queueEnrichment(rows.map((r) => r.id));
  }
}

export async function markPending(userId: string, ids: number[]): Promise<void> {
  if (!ids.length) return;
  await db
    .update(dialsTable)
    .set({ enrichmentStatus: "pending" })
    .where(and(eq(dialsTable.userId, userId), inArray(dialsTable.id, ids)));
}

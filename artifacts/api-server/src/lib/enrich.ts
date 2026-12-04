import { and, eq, inArray } from "drizzle-orm";
import { db, dialsTable, type Dial } from "@workspace/db";
import { classify, fetchPage, parseMeta, type HealthStatus, type PageMeta } from "./fetchPage";
import { downloadImage, screenshot, storeImage, thumbnailPublicUrl } from "./thumbnails";
import { deriveSiteStyle, type PageStyleInput, type SiteStyle } from "./color";
import { getSettingsRow, mergePrefs } from "./settings";
import { tagLinks, type TagInput, type TagOutput } from "./tagging";
import { bumpJob, createRunner } from "./jobs";
import { domainOf } from "./urls";
import { queueIndex } from "./searchIndex";
import type { SiteLayoutData } from "./layout";
import { logger } from "./logger";

export interface EnrichOptions {
  metadata?: boolean; // refresh title/description/favicon
  thumbnail?: boolean; // derive a thumbnail if missing
  forceThumbnail?: boolean; // recapture even if one exists
  /**
   * Prefer a real screenshot over the site's preview image. "if_picture_style" does so only when
   * the user shows page pictures on tiles (Settings → Tile pictures → Page picture). Bulk adds and
   * imports leave this unset so they never open a headless browser per link up front.
   */
  screenshotFirst?: boolean | "if_picture_style";
  tags?: boolean; // generate tags/category/content type
  health?: boolean; // store the link-health verdict (default true)
  layout?: boolean; // read the page layout for the minimal tile when the dial has none yet
  forceLayout?: boolean; // re-read the page layout even if one is stored
}

/** Background "Refresh tile pictures": only the layout (and site colour), nothing else changes. */
export const LAYOUT_ONLY: EnrichOptions = { health: false, layout: true };

const FULL: EnrichOptions = { metadata: true, thumbnail: true, tags: true, health: true };

/** Enrichment for a single link the user just added or refreshed. */
export const FULL_SINGLE: EnrichOptions = { ...FULL, screenshotFirst: "if_picture_style" };

/**
 * Quick-fetch verdicts worth a headless-browser attempt. "blocked" is included on purpose: some
 * sites refuse plain fetches but let a real browser in, and the browser's own answer is checked
 * before anything is saved. "broken" and "timeout" sites are skipped.
 */
const SCREENSHOT_WORTHY: HealthStatus[] = ["ok", "redirected", "unreadable", "blocked"];

/** Verdicts where the fetched HTML is the real page (not a bot check or error page). */
const REAL_PAGE: HealthStatus[] = ["ok", "redirected", "unreadable"];

async function wantsScreenshotFirst(userId: string, opt: EnrichOptions["screenshotFirst"]): Promise<boolean> {
  if (opt !== "if_picture_style") return !!opt;
  try {
    return mergePrefs((await getSettingsRow(userId)).prefs).thumbStyle === "picture";
  } catch {
    return false;
  }
}

const enrichRunner = createRunner(4);
const healthRunner = createRunner(8);

export function faviconFallback(domain: string): string {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;
}

function requestTags(_userId: string, input: TagInput): TagOutput {
  return tagLinks([input])[0]!;
}

// ---------------------------------------------------------------- core

async function deriveThumbnail(
  dial: Dial,
  meta: PageMeta | null,
  pageReachable: boolean,
  screenshotFirst: boolean,
): Promise<{
  thumbnailUrl: string | null;
  thumbnailSource: "og" | "screenshot" | "favicon" | "none";
  style?: PageStyleInput;
  layout?: SiteLayoutData | null;
}> {
  const tryOg = async () => {
    if (!meta?.imageUrl) return null;
    const img = await downloadImage(meta.imageUrl);
    if (!img) return null;
    const key = await storeImage(img.buf, img.contentType);
    return { thumbnailUrl: thumbnailPublicUrl(key), thumbnailSource: "og" as const };
  };
  const tryShot = async () => {
    if (!pageReachable) return null;
    const shot = await screenshot(dial.finalUrl ?? dial.url);
    if (!shot.ok) {
      logger.info({ dialId: dial.id, reason: shot.reason, status: shot.status }, "Screenshot not saved");
      return null;
    }
    const key = await storeImage(shot.buf, "image/jpeg");
    return { thumbnailUrl: thumbnailPublicUrl(key), thumbnailSource: "screenshot" as const, style: shot.style, layout: shot.layout };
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
      if (meta?.text) patch.pageText = meta.text.slice(0, 4000);
    }
    if (!dial.faviconUrl && !patch.faviconUrl) patch.faviconUrl = faviconFallback(domain);

    let renderedStyle: PageStyleInput | undefined;
    const reachable = SCREENSHOT_WORTHY.includes(verdict.status);
    let layoutTried = false;
    if (opts.forceThumbnail || (opts.thumbnail && !dial.thumbnailUrl)) {
      const shotFirst = await wantsScreenshotFirst(dial.userId, opts.screenshotFirst);
      const thumb = await deriveThumbnail({ ...dial, finalUrl: result.finalUrl }, meta, reachable, shotFirst);
      renderedStyle = thumb.style;
      if (thumb.thumbnailSource === "screenshot") {
        layoutTried = true;
        if (thumb.layout) patch.siteLayout = thumb.layout;
      }
      // Old images are kept in storage on purpose: restore points may still reference them.
      if (thumb.thumbnailUrl || !dial.thumbnailUrl) {
        patch.thumbnailUrl = thumb.thumbnailUrl;
        patch.thumbnailSource = thumb.thumbnailSource;
      }
    }

    // The page's layout for the minimal tile. The picture above may have come from the site's
    // preview image, so open the page once more just to read its layout. Only for single links and
    // explicit refreshes: bulk adds and imports never open a browser per link up front.
    const wantLayout = opts.screenshotFirst !== undefined || opts.forceThumbnail || opts.forceLayout || (opts.layout && !dial.siteLayout);
    if (wantLayout && !layoutTried && reachable) {
      try {
        const shot = await screenshot(result.finalUrl ?? dial.url);
        if (shot.ok) {
          if (shot.layout) patch.siteLayout = shot.layout;
          renderedStyle ??= shot.style;
        }
      } catch (err) {
        logger.warn({ err: (err as Error).message, dialId }, "Layout capture failed");
      }
    }

    // Site colour for minimal tiles: the rendered page when we screenshotted it, else the fetched
    // HTML, but only when that HTML is the real page (a bot-check page's colours would be wrong).
    const style: SiteStyle | null = renderedStyle
      ? deriveSiteStyle(renderedStyle)
      : meta && REAL_PAGE.includes(verdict.status) && (opts.metadata || opts.thumbnail)
        ? deriveSiteStyle({ themeColors: meta.themeColors, colorScheme: meta.colorScheme })
        : null;
    if (style) {
      if (style.color) patch.siteColor = style.color;
      if (style.dark !== null) patch.siteDark = style.dark;
      // A site that follows the viewer's theme: clear any earlier light/dark guess.
      else if (style.adaptive) patch.siteDark = null;
    }

    if (opts.tags) {
      const tagged = requestTags(dial.userId, {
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
      queueIndex([id]);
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

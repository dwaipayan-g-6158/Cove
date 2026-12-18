import { currentStore, dials as dialsRepo, runWithStore, T, type DialPatch, type Store } from "@workspace/datastore";
import type { Dial } from "./library";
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
import { googleFaviconUrl, resolveFavicon } from "./favicon";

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
  keepUserPicture?: boolean; // Retake all: keep a picture the user chose, and keep a screenshot over a lesser one
  lowPriority?: boolean; // Retake all, Refresh tile pictures: own one-at-a-time lane, so a whole-library run can't hold up links you add meanwhile
}

/** Background "Refresh tile pictures": only the layout (and site colour), nothing else changes. Whole-library, so it runs on the slow lane. */
export const LAYOUT_ONLY: EnrichOptions = { health: false, layout: true, lowPriority: true };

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

/** Pure decision: should this enrichment try a real screenshot before the preview image? */
export function screenshotPreferred(
  prefs: { realPageCapture?: boolean; thumbStyle?: string },
  opt: EnrichOptions["screenshotFirst"],
): boolean {
  if (opt === true) return true;
  // "Capture real webpage as thumbnail": a real screenshot first, the preview image as fallback.
  if (prefs.realPageCapture) return true;
  if (opt !== "if_picture_style") return false;
  return prefs.thumbStyle === "picture";
}

async function wantsScreenshotFirst(userId: string, opt: EnrichOptions["screenshotFirst"]): Promise<boolean> {
  if (opt === true) return true;
  try {
    return screenshotPreferred(mergePrefs((await getSettingsRow(userId)).prefs), opt);
  } catch {
    return false;
  }
}

const enrichRunner = createRunner(4);
/**
 * Whole-library work (Retake all) runs here, one link at a time. It never fills the main lane's four workers, and it holds
 * at most one of the two screenshot slots, so a link added meanwhile (or a manual capture) always finds a free one.
 */
const backgroundRunner = createRunner(1);
const healthRunner = createRunner(8);

/** The placeholder icon for a link that has none yet; enrichment replaces it with a probed icon (see favicon.ts). */
export function faviconFallback(domain: string): string {
  return googleFaviconUrl(domain);
}

/** Pictures the user chose (an upload, an image link, a page capture) are never replaced by an automatic retake. */
export function retakeable(source: string | null | undefined): boolean {
  return source !== "upload" && source !== "custom" && source !== "capture";
}

/**
 * Pure: what Retake all may and may not replace. Drops the new picture from the patch when the dial now holds one
 * the user chose (an upload, an image link or a page capture, even if chosen while the retake ran), or when it
 * holds a real screenshot and the retake only found a lesser picture (an og image, the logo). Every other field
 * still applies.
 */
export function keepPictureOnRetake(patch: DialPatch, current: { thumbnailSource?: string | null }, on: boolean): DialPatch {
  if (!on) return patch;
  const chosen = !retakeable(current.thumbnailSource);
  const downgrade = current.thumbnailSource === "screenshot" && patch.thumbnailSource !== undefined && patch.thumbnailSource !== "screenshot";
  if (!chosen && !downgrade) return patch;
  const { thumbnailUrl: _url, thumbnailSource: _source, ...rest } = patch;
  return rest;
}

type PictureFields = { thumbnailUrl?: string | null; thumbnailSource?: string | null };

/**
 * Pure: a refresh decides its picture from the tile as it was when the run started, then spends seconds on the page and
 * the screenshot. If the picture changed in that time (the user uploaded one, set an image link, captured a page, or
 * another run finished first) the new picture is dropped from the patch; every other field still applies.
 */
export function keepPictureChosenMeanwhile(patch: DialPatch, started: PictureFields, current: PictureFields): DialPatch {
  const same = (started.thumbnailUrl ?? null) === (current.thumbnailUrl ?? null) && (started.thumbnailSource ?? null) === (current.thumbnailSource ?? null);
  if (same) return patch;
  const { thumbnailUrl: _url, thumbnailSource: _source, ...rest } = patch;
  return rest;
}

/** The fields a user can edit while enrichment runs. */
type UserEditable = Pick<Dial, "title" | "titleLocked" | "description" | "tags" | "category" | "contentType">;

/**
 * Pure: drop from the enrichment patch every field the user changed between the start of
 * enrichment and now, so a PATCH made meanwhile keeps the user's value.
 */
export function keepUserEdits(start: UserEditable, current: UserEditable, patch: DialPatch): DialPatch {
  const out: DialPatch = { ...patch };
  if (current.titleLocked || current.title !== start.title) delete out.title;
  if (current.description !== start.description) delete out.description;
  if (current.category !== start.category) delete out.category;
  if (current.contentType !== start.contentType) delete out.contentType;
  if (current.tags.join("\n") !== start.tags.join("\n")) delete out.tags;
  return out;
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
  shotTried: boolean;
}> {
  let shotTried = false;
  const tryOg = async () => {
    if (!meta?.imageUrl) return null;
    const img = await downloadImage(meta.imageUrl);
    if (!img) return null;
    const key = await storeImage(img.buf, img.contentType);
    return { thumbnailUrl: thumbnailPublicUrl(key), thumbnailSource: "og" as const };
  };
  const tryShot = async () => {
    if (!pageReachable) return null;
    shotTried = true;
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
      if (got) return { ...got, shotTried };
    } catch (err) {
      logger.warn({ err: (err as Error).message, dialId: dial.id }, "Thumbnail step failed");
    }
  }
  return { thumbnailUrl: null, thumbnailSource: "favicon", shotTried };
}

/** Fetch the page once and derive everything Cove knows about the link. */
/**
 * `start` is the dial as it was when the work was QUEUED (POST /dials passes the new row): with all enrichment slots busy a
 * PATCH can land before this runs, and an edit made then must not be mistaken for the starting value.
 */
export async function enrichDial(dialId: string, opts: EnrichOptions = FULL, start?: UserEditable): Promise<void> {
  const st = currentStore();
  const dial = await dialsRepo.byIdAny(st, dialId);
  if (!dial) return;
  // Queued before the user chose a picture for it: nothing left to retake.
  if (opts.keepUserPicture && !retakeable(dial.thumbnailSource)) return;
  await dialsRepo.update(st, dialId, { enrichmentStatus: "processing" });
  try {
    const result = await fetchPage(dial.url);
    const meta = result.html ? parseMeta(result.html, result.finalUrl) : null;
    const verdict = classify(result, meta);
    const patch: DialPatch =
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
      if (meta?.text) patch.pageText = meta.text.slice(0, 4000);
    }
    // The icon: the page's own, else the stored one, else a probed fallback (null shows the site's initial). Looked up
    // when metadata is refreshed, or when the link has no icon yet.
    if (opts.metadata || !dial.faviconUrl) {
      patch.faviconUrl = await resolveFavicon({ pageIcon: opts.metadata ? (meta?.faviconUrl ?? null) : null, stored: dial.faviconUrl, pageUrl: dial.url });
    }

    let renderedStyle: PageStyleInput | undefined;
    const reachable = SCREENSHOT_WORTHY.includes(verdict.status);
    let layoutTried = false;
    if (opts.forceThumbnail || (opts.thumbnail && !dial.thumbnailUrl)) {
      const shotFirst = await wantsScreenshotFirst(dial.userId, opts.screenshotFirst);
      const thumb = await deriveThumbnail({ ...dial, finalUrl: result.finalUrl }, meta, reachable, shotFirst);
      renderedStyle = thumb.style;
      // A capture that failed or timed out isn't tried again just for the layout.
      if (thumb.shotTried) layoutTried = true;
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
    // Re-read right before writing: edits the user made while this ran win over the derived values.
    const current = await dialsRepo.byIdAny(st, dialId);
    if (!current) return;
    const write = keepPictureChosenMeanwhile(keepUserEdits(start ?? dial, current, patch), dial, current);
    await dialsRepo.update(st, dialId, keepPictureOnRetake(write, current, !!opts.keepUserPicture));
  } catch (err) {
    logger.error({ err, dialId }, "Enrichment failed");
    await dialsRepo.update(st, dialId, { enrichmentStatus: "failed", faviconUrl: dial.faviconUrl ?? faviconFallback(domainOf(dial.url)) });
    throw err;
  }
}

/** Health only: one fetch, update status fields. */
export async function checkDialHealth(dialId: string): Promise<void> {
  const st = currentStore();
  const dial = await dialsRepo.byIdAny(st, dialId);
  if (!dial) return;
  const result = await fetchPage(dial.url);
  const meta = result.html ? parseMeta(result.html, result.finalUrl) : null;
  const verdict = classify(result, meta);
  await dialsRepo.update(st, dialId, {
    healthStatus: verdict.status,
    healthNote: verdict.note,
    httpStatus: result.httpStatus,
    finalUrl: result.finalUrl !== dial.url ? result.finalUrl : null,
    healthCheckedAt: new Date(),
  });
}

/** The request's Data Store connection, kept for background work started from that request. */
function capturedStore(): Store | null {
  try {
    return currentStore();
  } catch {
    return null;
  }
}

/** Which lane a run belongs on: only whole-library jobs (lowPriority) are slow enough to need their own. */
export function enrichLane(opts: EnrichOptions): "main" | "background" {
  return opts.lowPriority ? "background" : "main";
}

export function queueEnrichment(dialIds: string[], opts: EnrichOptions = FULL, jobId?: string, starts?: ReadonlyMap<string, UserEditable>): void {
  const st = capturedStore();
  if (!st) return;
  const runner = enrichLane(opts) === "background" ? backgroundRunner : enrichRunner;
  for (const id of dialIds) {
    runner.push(() =>
      runWithStore(st, async () => {
        let ok = true;
        try {
          await enrichDial(id, opts, starts?.get(id));
        } catch {
          ok = false;
        }
        const d = await dialsRepo.byIdAny(st, id).catch(() => null);
        if (d) queueIndex(d.userId, [id]);
        if (jobId) await bumpJob(jobId, ok);
      }),
    );
  }
}

export function queueHealthChecks(dialIds: string[], jobId?: string): void {
  const st = capturedStore();
  if (!st) return;
  for (const id of dialIds) {
    healthRunner.push(() =>
      runWithStore(st, async () => {
        let ok = true;
        try {
          await checkDialHealth(id);
        } catch (err) {
          ok = false;
          logger.warn({ err, dialId: id }, "Health check failed");
        }
        if (jobId) await bumpJob(jobId, ok);
      }),
    );
  }
}

/**
 * Links left "pending" or "processing" when the server stopped never finish on their own. At boot
 * (inside runWithStore with the Self Client store) re-queue every one of them, across all users.
 */
export async function resumePendingEnrichment(): Promise<number> {
  const st = currentStore();
  const rows = await st.select(T.dials, `enrichment_status IN ('pending', 'processing')`);
  const ids = rows.map((r) => String(r.id));
  if (ids.length) {
    queueEnrichment(ids, FULL);
    logger.info({ count: ids.length }, "Resumed interrupted enrichment");
  }
  return ids.length;
}

export async function markPending(userId: string, ids: string[]): Promise<void> {
  const st = currentStore();
  for (const d of await dialsRepo.byIds(st, userId, ids)) await dialsRepo.update(st, d.id, { enrichmentStatus: "pending" });
}

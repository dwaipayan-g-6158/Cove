import { currentStore, dials as dialsRepo, T } from "@workspace/datastore";
import { BROWSER_UA, fetchPage, parseMeta } from "./fetchPage";
import { createRunner } from "./jobs";
import { logger } from "./logger";
import { fetchPublic, NotPublicError } from "./safeFetch";

/**
 * Which icon a tile shows for a link whose page names none (a sign-in redirect, a page with no <link rel=icon>).
 *
 * Google's favicon service is asked by address (`domain_url=https://host`). The older `domain=host` form makes it
 * resolve the bare name as plain http; for sites like keep.google.com that finds nothing and answers HTTP 404 with a
 * default 16px globe, which the browser still decodes, so it was shown as if it were the site's icon.
 */
export function googleFaviconUrl(host: string): string {
  return `https://www.google.com/s2/favicons?domain_url=${encodeURIComponent(`https://${host}`)}&sz=128`;
}

function isGoogleFavicon(url: string): boolean {
  try {
    const u = new URL(url);
    return u.hostname === "www.google.com" && u.pathname === "/s2/favicons";
  } catch {
    return false;
  }
}

/** The bare-name Google form older rows were stored with: it can answer a default globe for a site it cannot resolve. */
export function isWeakFavicon(url: string | null | undefined): boolean {
  if (!url || !isGoogleFavicon(url)) return false;
  const q = new URL(url).searchParams;
  return q.has("domain") && !q.has("domain_url");
}

/** "none" is a definite no (404, not an image, a private address); "unknown" is a failure that says nothing about the icon. */
export type ProbeResult = "image" | "none" | "unknown";
export type Probe = (url: string) => Promise<ProbeResult>;

const PROBE_TIMEOUT_MS = 4_000;

/** Is this address an image? Only the headers are read, and every hop goes through fetchPublic's public-address check. */
export const probeImage: Probe = async (url) => {
  try {
    const { res } = await fetchPublic(url, {
      headers: { "user-agent": BROWSER_UA, accept: "image/*,*/*;q=0.5" },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    try {
      await res.body?.cancel();
    } catch {
      /* ignore */
    }
    if (res.status >= 200 && res.status < 300) {
      const isImage = (res.headers.get("content-type") ?? "").toLowerCase().startsWith("image/");
      return isImage && res.headers.get("content-length") !== "0" ? "image" : "none";
    }
    // Rate limiting and server errors say nothing about whether the icon exists.
    return res.status === 408 || res.status === 429 || res.status >= 500 ? "unknown" : "none";
  } catch (err) {
    return err instanceof NotPublicError ? "none" : "unknown";
  }
};

/** The icon a site's front page names (given the origin, e.g. https://host), or null. */
export type RootIcon = (origin: string) => Promise<string | null>;

const ROOT_TIMEOUT_MS = 6_000;

/**
 * Reads the site's front page (every hop through fetchPublic) and returns the icon it names. A link deep inside a
 * signed-in app lands on a sign-in page that names none, while the front page of the same host often does; the
 * redirect target is what the page's relative icon address is resolved against.
 */
export const fetchRootIcon: RootIcon = async (origin) => {
  try {
    const page = await fetchPage(`${origin}/`, ROOT_TIMEOUT_MS);
    return page.html ? parseMeta(page.html, page.finalUrl).faviconUrl : null;
  } catch {
    return null;
  }
};

/**
 * The icon to store for a link, in order: the page's own icon; a stored icon that is not Google's (a good icon is
 * never replaced by a weaker source); a stored Google icon, if it still loads (it is usually larger than the site's
 * own /favicon.ico, so a working one is never swapped out); the site's own /favicon.ico; the icon its front page
 * names (for links behind a sign-in); Google by address.
 * null means no source has one, and the tile shows the site's initial instead of a default globe.
 * A check that could not tell (a timeout) never turns a stored icon into null.
 */
export async function resolveFavicon(
  input: { pageIcon: string | null; stored: string | null; pageUrl: string },
  probe: Probe = probeImage,
  rootIcon: RootIcon = fetchRootIcon,
): Promise<string | null> {
  const { pageIcon, stored, pageUrl } = input;
  if (pageIcon) return pageIcon;
  if (stored && !isGoogleFavicon(stored)) return stored;
  let site: URL;
  try {
    site = new URL(pageUrl);
  } catch {
    return stored;
  }
  // A Google-served icon (the placeholder a new link starts with, or an older bare-name URL) is only trusted once it
  // has answered: for a host Google cannot find it answers HTTP 404 with a default globe.
  const storedState = stored ? await probe(stored) : null;
  if (stored && storedState !== "none") return stored;
  const direct = `${site.origin}/favicon.ico`;
  if ((await probe(direct)) === "image") return direct;
  const front = await rootIcon(site.origin);
  if (front) return front;
  const google = googleFaviconUrl(site.host);
  const viaGoogle = google === stored ? storedState : await probe(google);
  if (viaGoogle === "image") return google;
  return viaGoogle === "none" ? null : google;
}

const backfillRunner = createRunner(2);

/**
 * Boot backfill: re-resolve every link whose icon is the weak form or missing, two links at a time, in the background.
 * A link with no icon is looked at again on every boot (it may be one the front-page lookup can now fill).
 * Runs inside runWithStore with the Self Client store. A row whose icon changed meanwhile (an enrichment, an edit)
 * is left alone. Logs one summary when the last link is done.
 */
export async function backfillWeakFavicons(probe: Probe = probeImage, rootIcon: RootIcon = fetchRootIcon): Promise<number> {
  const st = currentStore();
  const owners = [...new Set((await st.select(T.users, "user_key IS NOT NULL")).map((r) => String(r.user_key)))];
  const weak = (await Promise.all(owners.map((userId) => dialsRepo.listForUser(st, userId)))).flat().filter((d) => !d.faviconUrl || isWeakFavicon(d.faviconUrl));
  const tally = { upgraded: 0, noIcon: 0, unchanged: 0 };
  let remaining = weak.length;
  for (const d of weak) {
    backfillRunner.push(async () => {
      try {
        let next = await resolveFavicon({ pageIcon: null, stored: d.faviconUrl, pageUrl: d.url }, probe, rootIcon);
        // When no check could tell, resolveFavicon hands back Google's address form unverified. A tile that is showing
        // a letter must not be given an icon nobody has seen load; the next boot looks again.
        if (next && next !== d.faviconUrl && isGoogleFavicon(next) && (await probe(next)) !== "image") next = null;
        const current = await dialsRepo.byIdAny(st, d.id);
        if (next === d.faviconUrl || !current || current.faviconUrl !== d.faviconUrl) tally.unchanged++;
        else {
          await dialsRepo.update(st, d.id, { faviconUrl: next });
          if (next) tally.upgraded++;
          else tally.noIcon++;
        }
      } finally {
        if (--remaining === 0) logger.info({ ...tally, total: weak.length }, "Favicon backfill finished");
      }
    });
  }
  if (weak.length) logger.info({ count: weak.length }, "Favicon backfill queued");
  return weak.length;
}

import { Router, type IRouter } from "express";
import { collections as collectionsRepo, currentStore, dials as dialsRepo, q, type DialPatch } from "@workspace/datastore";
import {
  BulkDialActionBody,
  RefreshDialLayoutsBody,
  CreateDialBody,
  MergeDialsBody,
  SetDialThumbnailBody,
  CreateDialsBulkBody,
  ListDialsQueryParams,
  PreviewUrlBody,
  ReorderDialsBody,
  UpdateDialBody,
} from "@workspace/api-zod";
import { cleanTags, notFound, queryBool, rowIdParam, unlockTokenOf, validate } from "../lib/http";
import { queueIndex, rankedForList } from "../lib/searchIndex";
import {
  ensureDefaultGroup,
  hiddenGroupIds,
  isVisible,
  logActivity,
  nextDialPosition,
  ownedCollection,
  ownedDialIds,
  ownedGroup,
  parseId,
  serializeDials,
  type Dial,
} from "../lib/library";
import { canonicalUrl, domainOf, normalizeInputUrl, titleFromUrl } from "../lib/urls";
import { fetchPage, parseMeta } from "../lib/fetchPage";
import { enrichDial, faviconFallback, FULL_SINGLE, LAYOUT_ONLY, markPending, queueEnrichment, queueHealthChecks, retakeable } from "../lib/enrich";
import { createJob, runningJob, serializeJob } from "../lib/jobs";
import { pageCaptureAvailable } from "../lib/settings";
import { captureFailureMessage, captureWithin, downloadImage, storeImage, thumbnailPublicUrl } from "../lib/thumbnails";
import type { SiteLayoutData } from "../lib/layout";
import { DeadlineError, withDeadline } from "../lib/deadline";
import { deriveSiteStyle } from "../lib/color";
import { uid } from "../middlewares/auth";

// Ids arrive from the generated zod schemas, which may still type them as numbers;
// Data Store ROWIDs are handled as digit strings throughout.
const sid = (v: unknown): string | null => (v === undefined || v === null ? null : parseId(v));

const router: IRouter = Router();

const st = () => currentStore();
const oneDial = (userId: string, id: string) => dialsRepo.owned(st(), userId, id);

async function serializeOne(d: Dial) {
  return (await serializeDials([d]))[0]!;
}

/** Resolve the target group: the given one (if owned) or the user's first group. */
async function resolveGroup(userId: string, groupId: unknown): Promise<string | null> {
  const gid = sid(groupId);
  if (gid) return (await ownedGroup(userId, gid))?.id ?? null;
  if (groupId) return null;
  return (await ensureDefaultGroup(userId)).id;
}

const time = (x: Date | null) => (x ? x.getTime() : null);
const byId = (a: Dial, b: Dial) => (BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0);
const SORTS: Record<string, (a: Dial, b: Dial) => number> = {
  manual: (a, b) => Number(b.pinned) - Number(a.pinned) || a.position - b.position || byId(a, b),
  recent: (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || byId(b, a),
  oldest: (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || byId(a, b),
  title: (a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()),
  most_visited: (a, b) => b.visitCount - a.visitCount || (time(b.lastVisitedAt) ?? 0) - (time(a.lastVisitedAt) ?? 0),
  last_visited: (a, b) => (time(b.lastVisitedAt) ?? -Infinity) - (time(a.lastVisitedAt) ?? -Infinity) || byId(b, a),
  least_recent_visit: (a, b) =>
    (time(a.lastVisitedAt) ?? -Infinity) - (time(b.lastVisitedAt) ?? -Infinity) || a.createdAt.getTime() - b.createdAt.getTime(),
};

router.get("/dials", async (req, res) => {
  const qp = validate(ListDialsQueryParams, req.query, res);
  if (!qp) return;
  const userId = uid(req);
  const hidden = await hiddenGroupIds(userId, unlockTokenOf(req));
  const groupId = sid(qp.groupId);
  if (groupId && hidden.includes(groupId)) {
    res.json({ items: [], total: 0 });
    return;
  }
  // Equality filters go to ZCQL; the rest are applied in memory.
  const where: string[] = [];
  if (groupId) where.push(`group_id = ${q(groupId)}`);
  if (qp.category) where.push(`category = ${q(qp.category)}`);
  if (qp.contentType) where.push(`content_type = ${q(qp.contentType)}`);
  if (qp.domain) where.push(`domain = ${q(qp.domain)}`);
  if (qp.health) where.push(`health_status = ${q(qp.health)}`);
  let pool = (await dialsRepo.listForUser(st(), userId, where.join(" AND "))).filter((d) => isVisible(d, hidden));

  if (qp.tags) {
    const tags = qp.tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
    if (tags.length) pool = pool.filter((d) => tags.every((t) => d.tags.includes(t)));
  }
  const inbox = queryBool(req.query.inbox);
  if (inbox !== undefined) pool = pool.filter((d) => d.inbox === inbox);
  const pinned = queryBool(req.query.pinned);
  if (pinned !== undefined) pool = pool.filter((d) => d.pinned === pinned);
  const collectionId = sid(qp.collectionId);
  if (qp.collectionId !== undefined && qp.collectionId !== null) {
    if (!collectionId || !(await ownedCollection(userId, collectionId))) return notFound(res, "Collection not found");
    const inColl = new Set((await collectionsRepo.items(st(), userId, { collectionIds: [collectionId] })).map((i) => i.dialId));
    pool = pool.filter((d) => inColl.has(d.id));
  }

  const offset = qp.offset ?? 0;
  const limit = qp.limit ?? 200;
  // Text search uses the same engine as Spotlight. Without an explicit sort the best match comes first.
  const text = qp.q?.trim();
  if (text) {
    const ranked = await rankedForList(userId, pool, text);
    if (!qp.sort) {
      res.json({ items: await serializeDials(ranked.slice(offset, offset + limit).map((r) => r.dial)), total: ranked.length });
      return;
    }
    const hit = new Set(ranked.map((r) => r.dial.id));
    pool = pool.filter((d) => hit.has(d.id));
  }
  pool.sort(SORTS[qp.sort ?? "manual"] ?? SORTS.manual!);
  res.json({ items: await serializeDials(pool.slice(offset, offset + limit)), total: pool.length });
});

router.post("/dials", async (req, res) => {
  const body = validate(CreateDialBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const url = normalizeInputUrl(body.url);
  if (!url) {
    res.status(400).json({ error: "That doesn't look like a web address." });
    return;
  }
  const inbox = body.inbox === true;
  const groupId = inbox ? null : await resolveGroup(userId, body.groupId);
  if (!inbox && groupId === null) return notFound(res, "Group not found");
  const title = body.title?.trim();
  const d = await dialsRepo.create(st(), userId, {
    groupId,
    inbox,
    notes: body.notes?.trim() || null,
    url,
    normalizedUrl: canonicalUrl(url),
    title: title || titleFromUrl(url),
    titleLocked: !!title,
    domain: domainOf(url),
    faviconUrl: faviconFallback(domainOf(url)),
    position: await nextDialPosition(userId, groupId),
    enrichmentStatus: "pending",
  });
  queueEnrichment([d.id], FULL_SINGLE, undefined, new Map([[d.id, d]]));
  await logActivity(userId, "added", `${inbox ? "Saved to Inbox" : "Saved"} ${d.title}`, d.id);
  res.status(201).json(await serializeOne(d));
});

router.post("/dials/preview", async (req, res) => {
  const body = validate(PreviewUrlBody, req.body, res);
  if (!body) return;
  const url = normalizeInputUrl(body.url);
  if (!url) {
    res.status(400).json({ error: "That doesn't look like a web address." });
    return;
  }
  const dup = await dialsRepo.byNormalizedUrl(st(), uid(req), canonicalUrl(url));
  const result = await fetchPage(url, 8000);
  const meta = result.html ? parseMeta(result.html, result.finalUrl) : null;
  res.json({
    url,
    finalUrl: result.finalUrl,
    domain: domainOf(url),
    title: meta?.title ?? null,
    description: meta?.description ?? null,
    imageUrl: meta?.imageUrl ?? null,
    faviconUrl: meta?.faviconUrl ?? faviconFallback(domainOf(url)),
    siteName: meta?.siteName ?? null,
    duplicateOf: dup?.id ?? null,
    reachable: !result.error && !result.timedOut && (result.httpStatus ?? 0) < 400,
  });
});

router.post("/dials/bulk", async (req, res) => {
  const body = validate(CreateDialsBulkBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const groupId = await resolveGroup(userId, body.groupId);
  if (groupId === null) return notFound(res, "Group not found");
  const seen = new Set((await dialsRepo.listForUser(st(), userId)).map((e) => e.normalizedUrl));
  const skipped: Array<{ url: string; reason: string }> = [];
  const toInsert: Array<{ url: string; norm: string }> = [];
  for (const raw of body.urls) {
    if (!raw.trim()) continue;
    const url = normalizeInputUrl(raw);
    if (!url) {
      skipped.push({ url: raw, reason: "Not a valid web address" });
      continue;
    }
    const norm = canonicalUrl(url);
    if (seen.has(norm)) {
      skipped.push({ url, reason: "Already in your library" });
      continue;
    }
    seen.add(norm);
    toInsert.push({ url, norm });
  }
  let pos = await nextDialPosition(userId, groupId);
  const rows: Dial[] = [];
  for (const t of toInsert)
    rows.push(
      await dialsRepo.create(st(), userId, {
        groupId,
        url: t.url,
        normalizedUrl: t.norm,
        title: titleFromUrl(t.url),
        domain: domainOf(t.url),
        faviconUrl: faviconFallback(domainOf(t.url)),
        position: pos++,
        enrichmentStatus: "pending",
      }),
    );
  queueEnrichment(rows.map((r) => r.id));
  if (rows.length) await logActivity(userId, "added", `Saved ${rows.length} link${rows.length === 1 ? "" : "s"} at once`);
  res.status(201).json({ created: await serializeDials(rows), skipped });
});

router.post("/dials/bulk-action", async (req, res) => {
  const body = validate(BulkDialActionBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const ids = await ownedDialIds(userId, body.ids);
  if (!ids.length) {
    res.json({ affected: 0, jobId: null });
    return;
  }
  let jobId: string | null = null;
  const plural = `${ids.length} dial${ids.length === 1 ? "" : "s"}`;
  switch (body.action) {
    case "move": {
      // groupId null = library only (also how Inbox links are archived).
      const groupId = body.groupId === null ? null : await resolveGroup(userId, body.groupId);
      if (body.groupId !== null && groupId === null) return notFound(res, "Group not found");
      let pos = await nextDialPosition(userId, groupId);
      for (const id of ids) await dialsRepo.update(st(), id, { groupId, inbox: false, position: pos++ });
      await logActivity(userId, "updated", `Moved ${plural}`);
      break;
    }
    case "delete":
      await dialsRepo.removeMany(st(), userId, ids);
      await logActivity(userId, "deleted", `Deleted ${plural}`);
      break;
    case "pin":
    case "unpin":
      for (const id of ids) await dialsRepo.update(st(), id, { pinned: body.action === "pin" });
      break;
    case "add_tags":
    case "remove_tags": {
      const tags = cleanTags(body.tags ?? []);
      if (!tags.length) {
        res.status(400).json({ error: "Provide at least one tag." });
        return;
      }
      for (const d of await dialsRepo.byIds(st(), userId, ids)) {
        const next = body.action === "add_tags" ? [...new Set([...d.tags, ...tags])] : d.tags.filter((t) => !tags.includes(t));
        await dialsRepo.update(st(), d.id, { tags: next });
      }
      queueIndex(userId, ids);
      break;
    }
    case "add_to_collection":
    case "remove_from_collection": {
      const collId = sid(body.collectionId);
      if (!collId || !(await ownedCollection(userId, collId))) return notFound(res, "Collection not found");
      if (body.action === "add_to_collection") {
        await collectionsRepo.addItems(st(), userId, collId, ids);
        await logActivity(userId, "collection", `Added ${plural} to a collection`);
      } else {
        await collectionsRepo.removeItems(st(), userId, collId, ids);
      }
      break;
    }
    case "recheck_health": {
      const job = await createJob(userId, "health", ids.length, `Checking ${plural}`);
      queueHealthChecks(ids, job.id);
      jobId = job.id;
      break;
    }
    case "refresh_thumbnail": {
      const job = await createJob(userId, "thumbnails", ids.length, `Retaking pictures for ${plural}`);
      queueEnrichment(ids, { thumbnail: true, forceThumbnail: true, screenshotFirst: true }, job.id);
      jobId = job.id;
      break;
    }
    case "re_enrich": {
      const job = await createJob(userId, "enrich", ids.length, `Refreshing details for ${plural}`);
      await markPending(userId, ids);
      queueEnrichment(ids, { metadata: true, thumbnail: true, forceThumbnail: true, tags: true }, job.id);
      jobId = job.id;
      break;
    }
  }
  res.json({ affected: ids.length, jobId });
});

const LAYOUT_JOB_MESSAGE = "Refreshing tile pictures";

router.post("/dials/refresh-layouts", async (req, res) => {
  const body = validate(RefreshDialLayoutsBody, req.body ?? {}, res);
  if (!body) return;
  const userId = uid(req);
  // One at a time per user: a second click returns the job that is already running.
  const running = await runningJob(userId, "thumbnails", LAYOUT_JOB_MESSAGE);
  if (running) {
    res.status(202).json(serializeJob(running));
    return;
  }
  const ids = (await dialsRepo.listForUser(st(), userId, body.all ? "" : "site_layout IS NULL")).map((r) => r.id);
  const job = await createJob(userId, "thumbnails", ids.length, LAYOUT_JOB_MESSAGE);
  queueEnrichment(ids, { ...LAYOUT_ONLY, forceLayout: !!body.all }, job.id);
  if (ids.length) await logActivity(userId, "enriched", `Refreshing tile pictures for ${ids.length} link${ids.length === 1 ? "" : "s"}`);
  res.status(202).json(serializeJob(job));
});

const RETAKE_JOB_MESSAGE = "Retaking tile pictures";

router.post("/dials/retake-pictures", async (req, res) => {
  const userId = uid(req);
  // One at a time per user: a second click returns the job that is already running.
  const running = await runningJob(userId, "thumbnails", RETAKE_JOB_MESSAGE);
  if (running) {
    res.status(202).json(serializeJob(running));
    return;
  }
  if (!pageCaptureAvailable()) {
    res.status(409).json({ error: "This server has no capture browser configured, so pictures can't be retaken." });
    return;
  }
  // Filtered here, not in SQL: a NOT IN would also drop the links whose source is null.
  const ids = (await dialsRepo.listForUser(st(), userId)).filter((d) => retakeable(d.thumbnailSource)).map((d) => d.id);
  const job = await createJob(userId, "thumbnails", ids.length, RETAKE_JOB_MESSAGE);
  queueEnrichment(ids, { thumbnail: true, forceThumbnail: true, screenshotFirst: true, keepUserPicture: true, lowPriority: true }, job.id);
  if (ids.length) await logActivity(userId, "enriched", `Retaking pictures for ${ids.length} link${ids.length === 1 ? "" : "s"}`);
  res.status(202).json(serializeJob(job));
});

router.post("/dials/reorder", async (req, res) => {
  const body = validate(ReorderDialsBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  let groupId: string | undefined;
  if (body.groupId !== undefined && body.groupId !== null) {
    const gid = sid(body.groupId);
    if (!gid || !(await ownedGroup(userId, gid))) return notFound(res, "Group not found");
    groupId = gid;
  }
  const owned = new Set(await ownedDialIds(userId, body.ids));
  let i = 0;
  for (const raw of body.ids) {
    const id = String(raw);
    if (!owned.has(id)) continue;
    await dialsRepo.update(st(), id, groupId ? { position: i++, groupId } : { position: i++ });
  }
  res.json({ ok: true });
});

// ---------------------------------------------------------------- duplicates

const TRACKING = /^(utm_|fbclid$|gclid$|dclid$|msclkid$|mc_cid$|mc_eid$|ref$|ref_src$|ref_url$|source$|src$|si$|igshid$|_hsenc$|_hsmi$|spm$|share$|feature$)/i;

/** Looser than canonicalUrl: also ignores protocol, case of the path, index pages and common share/tracking params. */
function looseKey(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, "") + (u.port ? `:${u.port}` : "");
    const params = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
    const qs = params.length ? `?${new URLSearchParams(params).toString()}` : "";
    const path = u.pathname
      .replace(/\/(index|default)\.(html?|php|aspx?)$/i, "")
      .replace(/\/+$/, "")
      .toLowerCase();
    const hash = u.hash.startsWith("#/") ? u.hash : "";
    return `${host}${path}${qs}${hash}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

router.get("/dials/duplicates", async (req, res) => {
  const userId = uid(req);
  const hidden = await hiddenGroupIds(userId, unlockTokenOf(req));
  const rows = (await dialsRepo.listForUser(st(), userId))
    .filter((d) => isVisible(d, hidden))
    .sort((a, b) => b.visitCount - a.visitCount || a.createdAt.getTime() - b.createdAt.getTime());
  const sets = new Map<string, Dial[]>();
  for (const r of rows) {
    const k = looseKey(r.url);
    sets.set(k, [...(sets.get(k) ?? []), r]);
  }
  const dupes = [...sets.entries()].filter(([, list]) => list.length > 1);
  const out = [];
  for (const [key, list] of dupes.slice(0, 200)) out.push({ key, dials: await serializeDials(list) });
  res.json({ sets: out, extraCount: dupes.reduce((n, [, l]) => n + l.length - 1, 0) });
});

router.post("/dials/merge", async (req, res) => {
  const body = validate(MergeDialsBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const keepId = sid(body.keepId);
  const keep = keepId ? await oneDial(userId, keepId) : null;
  if (!keep) return notFound(res, "Dial not found");
  const ids = (await ownedDialIds(userId, body.mergeIds)).filter((id) => id !== keep.id);
  if (!ids.length) {
    res.json(await serializeOne(keep));
    return;
  }
  const others = await dialsRepo.byIds(st(), userId, ids);
  const all = [keep, ...others];
  const notes = [...new Set(all.map((d) => d.notes?.trim()).filter((n): n is string => !!n))].join("\n\n");
  const lastVisited = all.map((d) => d.lastVisitedAt).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  // No transactions: copy collection memberships and update the kept dial first, then delete the others.
  const cols = await collectionsRepo.items(st(), userId, { dialIds: ids });
  for (const collectionId of new Set(cols.map((c) => c.collectionId))) await collectionsRepo.addItems(st(), userId, collectionId, [keep.id]);
  const merged = await dialsRepo.update(st(), keep.id, {
    tags: [...new Set(all.flatMap((d) => d.tags))].slice(0, 16),
    notes: notes || null,
    visitCount: all.reduce((n, d) => n + d.visitCount, 0),
    lastVisitedAt: lastVisited,
    pinned: all.some((d) => d.pinned),
    inbox: keep.groupId === null && all.every((d) => d.inbox),
    createdAt: all.reduce((m, d) => (d.createdAt < m ? d.createdAt : m), keep.createdAt),
  });
  await dialsRepo.removeMany(st(), userId, ids);
  await logActivity(userId, "updated", `Merged ${ids.length + 1} copies of ${keep.title}`, keep.id);
  res.json(await serializeOne(merged));
});

router.get("/dials/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const d = await oneDial(uid(req), id);
  if (!d) return notFound(res, "Dial not found");
  const hidden = await hiddenGroupIds(uid(req), unlockTokenOf(req));
  if (!isVisible(d, hidden)) return notFound(res, "Dial not found");
  res.json(await serializeOne(d));
});

router.patch("/dials/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const body = validate(UpdateDialBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const d = await oneDial(userId, id);
  if (!d) return notFound(res, "Dial not found");
  const patch: DialPatch = {};
  let reEnrich = false;
  if (body.url !== undefined) {
    const url = normalizeInputUrl(body.url);
    if (!url) {
      res.status(400).json({ error: "That doesn't look like a web address." });
      return;
    }
    if (url !== d.url) {
      Object.assign(patch, {
        url,
        normalizedUrl: canonicalUrl(url),
        domain: domainOf(url),
        finalUrl: null,
        healthStatus: "unchecked",
        healthNote: null,
        httpStatus: null,
        enrichmentStatus: "pending",
      });
      reEnrich = true;
    }
  }
  if (body.title !== undefined) {
    patch.title = body.title.trim();
    patch.titleLocked = true;
  }
  if (body.description !== undefined) patch.description = body.description;
  if (body.notes !== undefined) patch.notes = body.notes?.trim() || null;
  if (body.inbox !== undefined) patch.inbox = body.inbox;
  if (body.groupId !== undefined) {
    const gid = body.groupId === null ? null : await resolveGroup(userId, body.groupId);
    if (body.groupId !== null && gid === null) return notFound(res, "Group not found");
    if (gid !== d.groupId) {
      patch.groupId = gid;
      patch.position = await nextDialPosition(userId, gid);
    }
    // Filing a link into a group takes it out of the Inbox.
    if (body.inbox === undefined) patch.inbox = false;
  }
  if (body.tags !== undefined) patch.tags = cleanTags(body.tags);
  if (body.category !== undefined) patch.category = body.category;
  if (body.contentType !== undefined) patch.contentType = body.contentType;
  if (body.pinned !== undefined) patch.pinned = body.pinned;
  const updated = Object.keys(patch).length ? await dialsRepo.update(st(), id, patch) : d;
  if (!reEnrich && (patch.title !== undefined || patch.notes !== undefined || patch.tags !== undefined || patch.description !== undefined)) queueIndex(userId, [id]);
  if (reEnrich)
    queueEnrichment([id], { metadata: true, thumbnail: true, forceThumbnail: true, tags: body.tags === undefined, screenshotFirst: "if_picture_style" });
  res.json(await serializeOne(updated));
});

router.delete("/dials/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const d = await oneDial(uid(req), id);
  if (!d) return notFound(res, "Dial not found");
  await dialsRepo.removeMany(st(), uid(req), [id]);
  await logActivity(uid(req), "deleted", `Deleted ${d.title}`);
  res.status(204).end();
});

router.post("/dials/:id/visit", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const d = await oneDial(uid(req), id);
  if (!d) return notFound(res, "Dial not found");
  // Read-modify-write (no atomic increment); updatedAt is kept so a visit doesn't count as an edit.
  const updated = await dialsRepo.update(st(), id, { visitCount: d.visitCount + 1, lastVisitedAt: new Date(), updatedAt: d.updatedAt });
  await logActivity(uid(req), "visited", `Opened ${d.title}`, id);
  res.json(await serializeOne(updated));
});

const MAX_UPLOAD = 5 * 1024 * 1024;
// Answer well before AppSail cuts the request off (~30 s) with its own 408.
const ROUTE_DEADLINE_MS = 20_000;

router.post("/dials/:id/thumbnail", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const body = validate(SetDialThumbnailBody, req.body, res);
  if (!body) return;
  const d = await oneDial(uid(req), id);
  if (!d) return notFound(res, "Dial not found");
  const fail = (msg: string) => res.status(400).json({ error: msg });
  let patch: { thumbnailUrl: string | null; thumbnailSource: string; siteColor?: string; siteDark?: boolean | null; siteLayout?: SiteLayoutData };
  switch (body.source) {
    case "favicon":
      patch = { thumbnailUrl: null, thumbnailSource: "favicon" };
      break;
    case "capture": {
      let shot;
      try {
        // At the deadline the capture is dropped if it is still waiting for a browser slot, so it cannot run after the 504.
        shot = await captureWithin(d.finalUrl ?? d.url, ROUTE_DEADLINE_MS);
      } catch (err) {
        if (!(err instanceof DeadlineError)) throw err;
        res.status(504).json({ error: "Capturing the page took too long, so nothing was saved. Try again in a minute, or use an image link or upload." });
        return;
      }
      if (!shot.ok) return fail(captureFailureMessage(shot.reason, shot.status));
      patch = { thumbnailUrl: thumbnailPublicUrl(await storeImage(shot.buf, "image/jpeg")), thumbnailSource: "capture" };
      if (shot.layout) patch.siteLayout = shot.layout;
      const style = deriveSiteStyle(shot.style);
      if (style.color) patch.siteColor = style.color;
      if (style.dark !== null) patch.siteDark = style.dark;
      else if (style.adaptive) patch.siteDark = null;
      break;
    }
    case "url": {
      const src = body.imageUrl?.trim();
      if (!src || !/^https?:\/\//i.test(src)) return fail("Paste a full image address starting with https://");
      const img = await downloadImage(src, { minBytes: 200 });
      if (!img) return fail("That address didn't return a PNG, JPEG, WebP or GIF image (up to 5 MB).");
      patch = { thumbnailUrl: thumbnailPublicUrl(await storeImage(img.buf, img.contentType)), thumbnailSource: "custom" };
      break;
    }
    case "upload": {
      const m = body.data?.match(/^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/i);
      if (!m) return fail("Upload a PNG, JPEG, WebP or GIF image.");
      const buf = Buffer.from(m[2]!, "base64");
      if (buf.length > MAX_UPLOAD) return fail("That image is larger than 5 MB.");
      if (buf.length < 100) return fail("That image looks empty.");
      patch = {
        thumbnailUrl: thumbnailPublicUrl(await storeImage(buf, m[1]!.toLowerCase().replace("jpg", "jpeg"))),
        thumbnailSource: "upload",
      };
      break;
    }
  }
  const updated = await dialsRepo.update(st(), id, patch);
  await logActivity(uid(req), "updated", `Changed the picture for ${d.title}`, id);
  res.json(await serializeOne(updated));
});

router.post("/dials/:id/refresh", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const d = await oneDial(uid(req), id);
  if (!d) return notFound(res, "Dial not found");
  try {
    // Past the deadline the refresh carries on in the background; the dial answers "processing" and
    // the client polls until it is done.
    await withDeadline(
      enrichDial(id, { metadata: true, thumbnail: true, forceThumbnail: true, tags: true, screenshotFirst: "if_picture_style" }),
      ROUTE_DEADLINE_MS,
      "refresh",
    );
  } catch {
    /* status already recorded as failed on the dial, or still processing */
  }
  await logActivity(uid(req), "enriched", `Refreshed ${d.title}`, id);
  res.json(await serializeOne((await oneDial(uid(req), id)) ?? d));
});

export default router;

import { Router, type IRouter } from "express";
import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { collectionItemsTable, db, dialsTable, jobsTable } from "@workspace/db";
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
import { cleanTags, idParam, notFound, queryBool, unlockTokenOf, validate } from "../lib/http";
import { queueIndex, rankedForList } from "../lib/searchIndex";
import {
  ensureDefaultGroup,
  hiddenGroupIds,
  logActivity,
  nextDialPosition,
  ownedCollection,
  ownedDialIds,
  ownedGroup,
  serializeDials,
  visibleDialFilter,
} from "../lib/library";
import { canonicalUrl, domainOf, normalizeInputUrl, titleFromUrl } from "../lib/urls";
import { fetchPage, parseMeta } from "../lib/fetchPage";
import { enrichDial, faviconFallback, FULL_SINGLE, LAYOUT_ONLY, markPending, queueEnrichment, queueHealthChecks } from "../lib/enrich";
import { createJob, serializeJob } from "../lib/jobs";
import { captureFailureMessage, downloadImage, screenshot, storeImage, thumbnailPublicUrl } from "../lib/thumbnails";
import type { SiteLayoutData } from "../lib/layout";
import { deriveSiteStyle } from "../lib/color";
import { uid } from "../middlewares/auth";

const router: IRouter = Router();

async function oneDial(userId: string, id: number) {
  const [d] = await db
    .select()
    .from(dialsTable)
    .where(and(eq(dialsTable.id, id), eq(dialsTable.userId, userId)));
  return d;
}

async function serializeOne(id: number) {
  const [d] = await db.select().from(dialsTable).where(eq(dialsTable.id, id));
  return (await serializeDials([d!]))[0]!;
}

/** Resolve the target group: the given one (if owned) or the user's first group. */
async function resolveGroup(userId: string, groupId: number | null | undefined): Promise<number | null> {
  if (groupId) {
    const g = await ownedGroup(userId, groupId);
    if (!g) return null;
    return g.id;
  }
  return (await ensureDefaultGroup(userId)).id;
}

router.get("/dials", async (req, res) => {
  const q = validate(ListDialsQueryParams, req.query, res);
  if (!q) return;
  const userId = uid(req);
  const hidden = await hiddenGroupIds(userId, unlockTokenOf(req));
  if (q.groupId && hidden.includes(q.groupId)) {
    res.json({ items: [], total: 0 });
    return;
  }
  const conds: SQL[] = [eq(dialsTable.userId, userId), visibleDialFilter(hidden)];
  if (q.groupId) conds.push(eq(dialsTable.groupId, q.groupId));
  if (q.tags) {
    const tags = q.tags
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (tags.length) conds.push(sql`${dialsTable.tags} @> ARRAY[${sql.join(tags.map((t) => sql`${t}`), sql`, `)}]::text[]`);
  }
  if (q.category) conds.push(eq(dialsTable.category, q.category));
  if (q.contentType) conds.push(eq(dialsTable.contentType, q.contentType));
  if (q.domain) conds.push(eq(dialsTable.domain, q.domain));
  if (q.health) conds.push(eq(dialsTable.healthStatus, q.health));
  const inbox = queryBool(req.query.inbox);
  if (inbox !== undefined) conds.push(eq(dialsTable.inbox, inbox));
  const pinned = queryBool(req.query.pinned);
  if (pinned !== undefined) conds.push(eq(dialsTable.pinned, pinned));
  if (q.collectionId) {
    if (!(await ownedCollection(userId, q.collectionId))) return notFound(res, "Collection not found");
    conds.push(
      inArray(
        dialsTable.id,
        db.select({ id: collectionItemsTable.dialId }).from(collectionItemsTable).where(eq(collectionItemsTable.collectionId, q.collectionId)),
      ),
    );
  }
  const order = {
    manual: [desc(dialsTable.pinned), asc(dialsTable.position), asc(dialsTable.id)],
    recent: [desc(dialsTable.createdAt), desc(dialsTable.id)],
    oldest: [asc(dialsTable.createdAt), asc(dialsTable.id)],
    title: [asc(sql`lower(${dialsTable.title})`)],
    most_visited: [desc(dialsTable.visitCount), desc(dialsTable.lastVisitedAt)],
    last_visited: [sql`${dialsTable.lastVisitedAt} DESC NULLS LAST`, desc(dialsTable.id)],
    least_recent_visit: [sql`${dialsTable.lastVisitedAt} ASC NULLS FIRST`, asc(dialsTable.createdAt)],
  }[q.sort ?? "manual"];
  // Text search uses the same engine as Spotlight (word starts, initials, typos, filters in the text).
  // Without an explicit sort the best match comes first; with one, the matches are sorted that way.
  const text = q.q?.trim();
  if (text) {
    const ranked = await rankedForList(userId, and(...conds), text);
    if (!q.sort) {
      const offset = q.offset ?? 0;
      const page = ranked.slice(offset, offset + (q.limit ?? 200)).map((r) => r.dial);
      res.json({ items: await serializeDials(page), total: ranked.length });
      return;
    }
    conds.push(ranked.length ? inArray(dialsTable.id, ranked.map((r) => r.dial.id)) : sql`FALSE`);
  }
  const where = and(...conds);
  const [{ total } = { total: 0 }] = await db.select({ total: sql<number>`count(*)::int` }).from(dialsTable).where(where);
  const rows = await db
    .select()
    .from(dialsTable)
    .where(where)
    .orderBy(...order)
    .limit(q.limit ?? 200)
    .offset(q.offset ?? 0);
  res.json({ items: await serializeDials(rows), total: Number(total) });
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
  const [d] = await db
    .insert(dialsTable)
    .values({
      userId,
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
    })
    .returning();
  queueEnrichment([d!.id], FULL_SINGLE);
  await logActivity(userId, "added", `${inbox ? "Saved to Inbox" : "Saved"} ${d!.title}`, d!.id);
  res.status(201).json(await serializeOne(d!.id));
});

router.post("/dials/preview", async (req, res) => {
  const body = validate(PreviewUrlBody, req.body, res);
  if (!body) return;
  const url = normalizeInputUrl(body.url);
  if (!url) {
    res.status(400).json({ error: "That doesn't look like a web address." });
    return;
  }
  const [dup] = await db
    .select({ id: dialsTable.id })
    .from(dialsTable)
    .where(and(eq(dialsTable.userId, uid(req)), eq(dialsTable.normalizedUrl, canonicalUrl(url))))
    .limit(1);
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
  const existing = await db.select({ n: dialsTable.normalizedUrl }).from(dialsTable).where(eq(dialsTable.userId, userId));
  const seen = new Set(existing.map((e) => e.n));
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
  const rows = toInsert.length
    ? await db
        .insert(dialsTable)
        .values(
          toInsert.map((t) => ({
            userId,
            groupId,
            url: t.url,
            normalizedUrl: t.norm,
            title: titleFromUrl(t.url),
            domain: domainOf(t.url),
            faviconUrl: faviconFallback(domainOf(t.url)),
            position: pos++,
            enrichmentStatus: "pending",
          })),
        )
        .returning()
    : [];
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
  const inIds = and(eq(dialsTable.userId, userId), inArray(dialsTable.id, ids));
  let jobId: number | null = null;
  const plural = `${ids.length} dial${ids.length === 1 ? "" : "s"}`;
  switch (body.action) {
    case "move": {
      // groupId null = library only (also how Inbox links are archived).
      const groupId = body.groupId === null ? null : await resolveGroup(userId, body.groupId);
      if (body.groupId !== null && groupId === null) return notFound(res, "Group not found");
      let pos = await nextDialPosition(userId, groupId);
      await db.transaction(async (tx) => {
        for (const id of ids) await tx.update(dialsTable).set({ groupId, inbox: false, position: pos++ }).where(eq(dialsTable.id, id));
      });
      await logActivity(userId, "updated", `Moved ${plural}`);
      break;
    }
    case "delete":
      await db.delete(dialsTable).where(inIds);
      await logActivity(userId, "deleted", `Deleted ${plural}`);
      break;
    case "pin":
    case "unpin":
      await db.update(dialsTable).set({ pinned: body.action === "pin" }).where(inIds);
      break;
    case "add_tags":
    case "remove_tags": {
      const tags = cleanTags(body.tags ?? []);
      if (!tags.length) {
        res.status(400).json({ error: "Provide at least one tag." });
        return;
      }
      const arr = sql`ARRAY[${sql.join(tags.map((t) => sql`${t}`), sql`, `)}]::text[]`;
      await db
        .update(dialsTable)
        .set({
          tags:
            body.action === "add_tags"
              ? sql`ARRAY(SELECT DISTINCT unnest(${dialsTable.tags} || ${arr}))`
              : sql`ARRAY(SELECT t FROM unnest(${dialsTable.tags}) t WHERE NOT (t = ANY(${arr})))`,
        })
        .where(inIds);
      break;
    }
    case "add_to_collection":
    case "remove_from_collection": {
      if (!body.collectionId || !(await ownedCollection(userId, body.collectionId))) return notFound(res, "Collection not found");
      if (body.action === "add_to_collection") {
        await db
          .insert(collectionItemsTable)
          .values(ids.map((dialId) => ({ collectionId: body.collectionId!, dialId })))
          .onConflictDoNothing();
        await logActivity(userId, "collection", `Added ${plural} to a collection`);
      } else {
        await db
          .delete(collectionItemsTable)
          .where(and(eq(collectionItemsTable.collectionId, body.collectionId), inArray(collectionItemsTable.dialId, ids)));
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
  const [running] = await db
    .select()
    .from(jobsTable)
    .where(
      and(
        eq(jobsTable.userId, userId),
        eq(jobsTable.kind, "thumbnails"),
        eq(jobsTable.message, LAYOUT_JOB_MESSAGE),
        inArray(jobsTable.status, ["queued", "running"]),
      ),
    )
    .limit(1);
  if (running) {
    res.status(202).json(serializeJob(running));
    return;
  }
  const rows = await db
    .select({ id: dialsTable.id })
    .from(dialsTable)
    .where(body.all ? eq(dialsTable.userId, userId) : and(eq(dialsTable.userId, userId), sql`${dialsTable.siteLayout} IS NULL`));
  const ids = rows.map((r) => r.id);
  const job = await createJob(userId, "thumbnails", ids.length, LAYOUT_JOB_MESSAGE);
  queueEnrichment(ids, { ...LAYOUT_ONLY, forceLayout: !!body.all }, job.id);
  if (ids.length) await logActivity(userId, "enriched", `Refreshing tile pictures for ${ids.length} link${ids.length === 1 ? "" : "s"}`);
  res.status(202).json(serializeJob(job));
});

router.post("/dials/reorder", async (req, res) => {
  const body = validate(ReorderDialsBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  let groupId: number | null | undefined;
  if (body.groupId !== undefined && body.groupId !== null) {
    if (!(await ownedGroup(userId, body.groupId))) return notFound(res, "Group not found");
    groupId = body.groupId;
  }
  const ids = await ownedDialIds(userId, body.ids);
  const owned = new Set(ids);
  await db.transaction(async (tx) => {
    let i = 0;
    for (const id of body.ids) {
      if (!owned.has(id)) continue;
      await tx
        .update(dialsTable)
        .set(groupId ? { position: i++, groupId } : { position: i++ })
        .where(eq(dialsTable.id, id));
    }
  });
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
  const rows = await db
    .select()
    .from(dialsTable)
    .where(and(eq(dialsTable.userId, userId), visibleDialFilter(hidden)))
    .orderBy(desc(dialsTable.visitCount), asc(dialsTable.createdAt));
  const sets = new Map<string, typeof rows>();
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
  const keep = await oneDial(userId, body.keepId);
  if (!keep) return notFound(res, "Dial not found");
  const ids = (await ownedDialIds(userId, body.mergeIds)).filter((id) => id !== keep.id);
  if (!ids.length) {
    res.json(await serializeOne(keep.id));
    return;
  }
  const others = await db.select().from(dialsTable).where(inArray(dialsTable.id, ids));
  const all = [keep, ...others];
  const notes = [...new Set(all.map((d) => d.notes?.trim()).filter((n): n is string => !!n))].join("\n\n");
  const lastVisited = all.map((d) => d.lastVisitedAt).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  await db.transaction(async (tx) => {
    const cols = await tx
      .select({ c: collectionItemsTable.collectionId })
      .from(collectionItemsTable)
      .where(inArray(collectionItemsTable.dialId, ids));
    if (cols.length)
      await tx
        .insert(collectionItemsTable)
        .values([...new Set(cols.map((c) => c.c))].map((collectionId) => ({ collectionId, dialId: keep.id })))
        .onConflictDoNothing();
    await tx
      .update(dialsTable)
      .set({
        tags: [...new Set(all.flatMap((d) => d.tags))].slice(0, 16),
        notes: notes || null,
        visitCount: all.reduce((n, d) => n + d.visitCount, 0),
        lastVisitedAt: lastVisited,
        pinned: all.some((d) => d.pinned),
        inbox: keep.groupId === null && all.every((d) => d.inbox),
        createdAt: all.reduce((m, d) => (d.createdAt < m ? d.createdAt : m), keep.createdAt),
      })
      .where(eq(dialsTable.id, keep.id));
    await tx.delete(dialsTable).where(inArray(dialsTable.id, ids));
  });
  await logActivity(userId, "updated", `Merged ${ids.length + 1} copies of ${keep.title}`, keep.id);
  res.json(await serializeOne(keep.id));
});

router.get("/dials/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const d = await oneDial(uid(req), id);
  if (!d) return notFound(res, "Dial not found");
  const hidden = await hiddenGroupIds(uid(req), unlockTokenOf(req));
  if (d.groupId !== null && hidden.includes(d.groupId)) return notFound(res, "Dial not found");
  res.json(await serializeOne(id));
});

router.patch("/dials/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const body = validate(UpdateDialBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const d = await oneDial(userId, id);
  if (!d) return notFound(res, "Dial not found");
  const patch: Record<string, unknown> = {};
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
  if (Object.keys(patch).length) await db.update(dialsTable).set(patch).where(eq(dialsTable.id, id));
  if (!reEnrich && (patch.title !== undefined || patch.notes !== undefined || patch.tags !== undefined || patch.description !== undefined)) queueIndex([id]);
  if (reEnrich)
    queueEnrichment([id], { metadata: true, thumbnail: true, forceThumbnail: true, tags: body.tags === undefined, screenshotFirst: "if_picture_style" });
  res.json(await serializeOne(id));
});

router.delete("/dials/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const d = await oneDial(uid(req), id);
  if (!d) return notFound(res, "Dial not found");
  await db.delete(dialsTable).where(eq(dialsTable.id, id));
  await logActivity(uid(req), "deleted", `Deleted ${d.title}`);
  res.status(204).end();
});

router.post("/dials/:id/visit", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const d = await oneDial(uid(req), id);
  if (!d) return notFound(res, "Dial not found");
  await db
    .update(dialsTable)
    .set({ visitCount: sql`${dialsTable.visitCount} + 1`, lastVisitedAt: new Date(), updatedAt: d.updatedAt })
    .where(eq(dialsTable.id, id));
  await logActivity(uid(req), "visited", `Opened ${d.title}`, id);
  res.json(await serializeOne(id));
});

const MAX_UPLOAD = 5 * 1024 * 1024;

router.post("/dials/:id/thumbnail", async (req, res) => {
  const id = idParam(req, res);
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
      const shot = await screenshot(d.finalUrl ?? d.url);
      if (!shot.ok) return fail(captureFailureMessage(shot.reason, shot.status));
      patch = { thumbnailUrl: thumbnailPublicUrl(await storeImage(shot.buf, "image/jpeg")), thumbnailSource: "screenshot" };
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
  await db.update(dialsTable).set(patch).where(eq(dialsTable.id, id));
  await logActivity(uid(req), "updated", `Changed the picture for ${d.title}`, id);
  res.json(await serializeOne(id));
});

router.post("/dials/:id/refresh", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const d = await oneDial(uid(req), id);
  if (!d) return notFound(res, "Dial not found");
  try {
    await enrichDial(id, { metadata: true, thumbnail: true, forceThumbnail: true, tags: true, screenshotFirst: "if_picture_style" });
  } catch {
    /* status already recorded as failed on the dial */
  }
  await logActivity(uid(req), "enriched", `Refreshed ${d.title}`, id);
  res.json(await serializeOne(id));
});

export default router;

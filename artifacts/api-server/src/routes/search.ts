import { createHash } from "node:crypto";
import { Router, type IRouter } from "express";
import { currentStore, dials as dialsRepo, groups as groupsRepo, searchRepo } from "@workspace/datastore";
import {
  AddSavedSearchBody, RemoveSavedSearchQueryParams, AddSearchHistoryBody, BlockSearchDomainBody, GetSearchIndexQueryParams, ListSearchHistoryQueryParams, PinSearchResultBody,
  RecordSearchSelectionBody, SearchDialsQueryParams, UnpinSearchResultQueryParams,
} from "@workspace/api-zod";
import { unlockTokenOf, validate } from "../lib/http";
import { hiddenGroupIds, isVisible, ownedDialIds, serializeDials } from "../lib/library";
import { normalizeQuery, parseQuery } from "../lib/search";
import { groupIdsByName, indexStatus, reindexMissing, runSearch } from "../lib/searchIndex";
import { uid } from "../middlewares/auth";

const router: IRouter = Router();
const st = () => currentStore();
const HISTORY_CAP = 200;
const SELECTIONS_CAP = 2000;

router.get("/search", async (req, res) => {
  const q = validate(SearchDialsQueryParams, req.query, res);
  if (!q) return;
  const userId = uid(req);
  const hidden = await hiddenGroupIds(userId, unlockTokenOf(req));
  const parsed = parseQuery(q.q);
  const groupIds = parsed.group ? await groupIdsByName(userId, parsed.group) : null;
  const out = await runSearch({ userId, raw: q.q, parsed, hidden, groupIds, limit: q.limit ?? 20 });
  const serialized = await serializeDials(out.hits.map((r) => r.dial));
  res.json({
    query: q.q,
    text: parsed.text,
    filters: parsed.filters,
    results: out.hits.map((r, i) => ({
      dial: serialized[i]!,
      score: r.score,
      matchedOn: r.matchedOn,
      passage: r.passage,
      searchPinned: r.searchPinned,
    })),
    semantic: out.semantic,
    widen: out.widen,
  });
});

router.get("/search/status", async (req, res) => {
  res.json(await indexStatus(uid(req)));
});

// "Index my links": queue the links that have no meaning vectors yet. A no-op when meaning-based search is off.
router.post("/search/reindex", async (req, res) => {
  res.json({ queued: await reindexMissing(uid(req)) });
});

// ---------------------------------------------------------------- on-device index

const INDEX_DEFAULT = 20_000;

/**
 * A slim copy of the library for instant search on the device. Locked groups stay out (unless
 * unlocked with the usual token) and so do sites hidden from search. Sent with an ETag.
 */
router.get("/search/index", async (req, res) => {
  const q = validate(GetSearchIndexQueryParams, req.query, res);
  if (!q) return;
  const userId = uid(req);
  const limit = q.limit ?? INDEX_DEFAULT;
  const hidden = await hiddenGroupIds(userId, unlockTokenOf(req));
  const [blocked, all] = await Promise.all([searchRepo.blockedDomains.list(st(), userId), dialsRepo.listForUser(st(), userId)]);
  const visible = all.filter((d) => isVisible(d, hidden));
  const last = visible.reduce((m, d) => Math.max(m, d.updatedAt.getTime()), 0);
  const visits = visible.reduce((m, d) => m + d.visitCount, 0);
  const blockedDomains = [...blocked].sort();
  const version = createHash("sha1").update(JSON.stringify([visible.length, last, visits, limit, hidden, blockedDomains])).digest("hex").slice(0, 20);
  const etag = `W/"${version}"`;
  res.setHeader("ETag", etag);
  res.setHeader("Cache-Control", "private, no-cache");
  if (req.headers["if-none-match"] === etag) {
    res.status(304).end();
    return;
  }
  const ordered = [...visible]
    .sort(
      (a, b) =>
        b.visitCount - a.visitCount ||
        (b.lastVisitedAt?.getTime() ?? -1) - (a.lastVisitedAt?.getTime() ?? -1) ||
        (BigInt(b.id) > BigInt(a.id) ? 1 : -1),
    )
    .slice(0, limit + 1);
  const groupNames = await groupsRepo.names(st(), userId, [...new Set(ordered.map((d) => d.groupId).filter((g): g is string => !!g))]);
  const isBlocked = (domain: string) => blockedDomains.some((b) => domain === b || domain.endsWith(`.${b}`));
  const items = ordered
    .filter((r) => !isBlocked(r.domain))
    .slice(0, limit)
    .map((d) => ({
      id: d.id, title: d.title, url: d.url, domain: d.domain, tags: d.tags, groupName: d.groupId ? (groupNames.get(d.groupId) ?? null) : null,
      inbox: d.inbox, notes: d.notes?.slice(0, 200) ?? null, description: d.description?.slice(0, 200) ?? null, category: d.category,
      contentType: d.contentType, faviconUrl: d.faviconUrl, visitCount: d.visitCount, lastVisitedAt: d.lastVisitedAt, createdAt: d.createdAt,
      pinned: d.pinned,
    }));
  res.json({ version, total: visible.length, truncated: ordered.length > limit, items });
});

/** Remember which link was opened for a query, so it ranks higher next time. */
router.post("/search/selections", async (req, res) => {
  const body = validate(RecordSearchSelectionBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const queryNorm = normalizeQuery(body.query).slice(0, 120);
  if (queryNorm.length < 1 || !(await ownedDialIds(userId, [body.dialId])).length) {
    res.json({ ok: true });
    return;
  }
  await searchRepo.selections.record(st(), userId, queryNorm, String(body.dialId), SELECTIONS_CAP);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- history

router.get("/search/history", async (req, res) => {
  const q = validate(ListSearchHistoryQueryParams, req.query, res);
  if (!q) return;
  res.json(await searchRepo.history.recent(st(), uid(req), q.limit ?? 10));
});

router.post("/search/history", async (req, res) => {
  const body = validate(AddSearchHistoryBody, req.body, res);
  if (!body) return;
  const query = body.query.trim().replace(/\s+/g, " ");
  if (query.length >= 2) await searchRepo.history.add(st(), uid(req), query, HISTORY_CAP);
  res.json({ ok: true });
});

router.delete("/search/history", async (req, res) => {
  await searchRepo.history.clear(st(), uid(req));
  res.json({ ok: true });
});

// ---------------------------------------------------------------- pins

router.post("/search/pins", async (req, res) => {
  const body = validate(PinSearchResultBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  if (!(await ownedDialIds(userId, [body.dialId])).length) {
    res.status(404).json({ error: "Link not found" });
    return;
  }
  await searchRepo.pins.add(st(), userId, normalizeQuery(body.query), String(body.dialId));
  res.json({ ok: true });
});

router.delete("/search/pins", async (req, res) => {
  const q = validate(UnpinSearchResultQueryParams, req.query, res);
  if (!q) return;
  await searchRepo.pins.remove(st(), uid(req), normalizeQuery(q.query), String(q.dialId));
  res.json({ ok: true });
});

// ---------------------------------------------------------------- saved searches

const SAVED_CAP = 20;

router.get("/search/saved", async (req, res) => {
  const rows = await searchRepo.savedSearches.list(st(), uid(req), SAVED_CAP);
  res.json(rows.map((r) => ({ query: r.query, createdAt: r.createdAt.toISOString() })));
});

router.post("/search/saved", async (req, res) => {
  const body = validate(AddSavedSearchBody, req.body, res);
  if (!body) return;
  const query = body.query.trim().replace(/\s+/g, " ");
  if (!query) {
    res.status(400).json({ error: "Query is empty" });
    return;
  }
  await searchRepo.savedSearches.save(st(), uid(req), normalizeQuery(query), query, SAVED_CAP);
  res.json({ ok: true });
});

router.delete("/search/saved", async (req, res) => {
  const q = validate(RemoveSavedSearchQueryParams, req.query, res);
  if (!q) return;
  await searchRepo.savedSearches.remove(st(), uid(req), normalizeQuery(q.query));
  res.json({ ok: true });
});

// ---------------------------------------------------------------- blocked domains

function cleanDomain(v: string): string {
  return v.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
}

router.get("/search/blocked-domains", async (req, res) => {
  res.json(await searchRepo.blockedDomains.list(st(), uid(req)));
});

router.post("/search/blocked-domains", async (req, res) => {
  const body = validate(BlockSearchDomainBody, req.body, res);
  if (!body) return;
  const domain = cleanDomain(body.domain);
  if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(domain) && domain !== "localhost") {
    res.status(400).json({ error: "That doesn't look like a domain" });
    return;
  }
  await searchRepo.blockedDomains.add(st(), uid(req), domain);
  res.json({ ok: true });
});

router.delete("/search/blocked-domains/:domain", async (req, res) => {
  await searchRepo.blockedDomains.remove(st(), uid(req), cleanDomain(String(req.params.domain)));
  res.json({ ok: true });
});

export default router;

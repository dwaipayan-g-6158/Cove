import { createHash } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, dialsTable, groupsTable, searchBlockedDomainsTable, searchHistoryTable, searchPinsTable, searchSelectionsTable } from "@workspace/db";
import {
  AddSearchHistoryBody, BlockSearchDomainBody, GetSearchIndexQueryParams, ListSearchHistoryQueryParams, PinSearchResultBody,
  RecordSearchSelectionBody, SearchDialsQueryParams, UnpinSearchResultQueryParams,
} from "@workspace/api-zod";
import { unlockTokenOf, validate } from "../lib/http";
import { hiddenGroupIds, ownedDialIds, serializeDials, visibleDialFilter } from "../lib/library";
import { normalizeQuery, parseQuery } from "../lib/search";
import { indexStatus, runSearch } from "../lib/searchIndex";
import { uid } from "../middlewares/auth";

const router: IRouter = Router();
const HISTORY_CAP = 200;
const SELECTIONS_CAP = 2000;

router.get("/search", async (req, res) => {
  const q = validate(SearchDialsQueryParams, req.query, res);
  if (!q) return;
  const userId = uid(req);
  const hidden = await hiddenGroupIds(userId, unlockTokenOf(req));
  const parsed = parseQuery(q.q);
  let groupIds: number[] | null = null;
  if (parsed.group) {
    const groups = await db.select({ id: groupsTable.id, name: groupsTable.name }).from(groupsTable).where(eq(groupsTable.userId, userId));
    const needle = parsed.group.toLowerCase();
    const exact = groups.filter((g) => g.name.toLowerCase() === needle);
    groupIds = (exact.length ? exact : groups.filter((g) => g.name.toLowerCase().includes(needle))).map((g) => g.id);
  }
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
  const [blocked, stamp] = await Promise.all([
    db.select({ domain: searchBlockedDomainsTable.domain }).from(searchBlockedDomainsTable).where(eq(searchBlockedDomainsTable.userId, userId)),
    db.execute<{ n: number; last: Date | null; visits: number }>(sql`
      SELECT count(*)::int AS n, max(updated_at) AS last, coalesce(sum(visit_count), 0)::int AS visits
      FROM dials WHERE user_id = ${userId} AND ${visibleDialFilter(hidden)}
    `),
  ]);
  const s = stamp.rows[0];
  const blockedDomains = blocked.map((b) => b.domain).sort();
  const version = createHash("sha1").update(JSON.stringify([s?.n, s?.last, s?.visits, limit, hidden, blockedDomains])).digest("hex").slice(0, 20);
  const etag = `W/"${version}"`;
  res.setHeader("ETag", etag);
  res.setHeader("Cache-Control", "private, no-cache");
  if (req.headers["if-none-match"] === etag) {
    res.status(304).end();
    return;
  }
  const rows = await db
    .select({
      id: dialsTable.id, title: dialsTable.title, url: dialsTable.url, domain: dialsTable.domain, tags: dialsTable.tags,
      groupName: groupsTable.name, inbox: dialsTable.inbox, notes: sql<string | null>`left(${dialsTable.notes}, 200)`,
      description: sql<string | null>`left(${dialsTable.description}, 200)`, category: dialsTable.category, contentType: dialsTable.contentType,
      faviconUrl: dialsTable.faviconUrl, visitCount: dialsTable.visitCount, lastVisitedAt: dialsTable.lastVisitedAt,
      createdAt: dialsTable.createdAt, pinned: dialsTable.pinned,
    })
    .from(dialsTable)
    .leftJoin(groupsTable, eq(groupsTable.id, dialsTable.groupId))
    .where(and(eq(dialsTable.userId, userId), visibleDialFilter(hidden)))
    .orderBy(desc(dialsTable.visitCount), sql`${dialsTable.lastVisitedAt} DESC NULLS LAST`, desc(dialsTable.id))
    .limit(limit + 1);
  const isBlocked = (domain: string) => blockedDomains.some((b) => domain === b || domain.endsWith(`.${b}`));
  const items = rows.filter((r) => !isBlocked(r.domain)).slice(0, limit);
  res.json({ version, total: Number(s?.n ?? items.length), truncated: rows.length > limit, items });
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
  await db
    .insert(searchSelectionsTable)
    .values({ userId, queryNorm, dialId: body.dialId })
    .onConflictDoUpdate({
      target: [searchSelectionsTable.userId, searchSelectionsTable.queryNorm, searchSelectionsTable.dialId],
      set: { count: sql`${searchSelectionsTable.count} + 1`, lastAt: new Date() },
    });
  // Keep the newest entries only.
  await db.execute(sql`
    DELETE FROM ${searchSelectionsTable} WHERE user_id = ${userId} AND (query_norm, dial_id) NOT IN (
      SELECT query_norm, dial_id FROM ${searchSelectionsTable} WHERE user_id = ${userId} ORDER BY last_at DESC LIMIT ${SELECTIONS_CAP}
    )
  `);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- history

router.get("/search/history", async (req, res) => {
  const q = validate(ListSearchHistoryQueryParams, req.query, res);
  if (!q) return;
  const rows = await db.execute<{ query: string; created_at: Date }>(sql`
    SELECT query, max(created_at) AS created_at FROM ${searchHistoryTable}
    WHERE user_id = ${uid(req)} GROUP BY query ORDER BY max(created_at) DESC LIMIT ${q.limit ?? 10}
  `);
  res.json(rows.rows.map((r) => ({ query: r.query, createdAt: new Date(r.created_at) })));
});

router.post("/search/history", async (req, res) => {
  const body = validate(AddSearchHistoryBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const query = body.query.trim().replace(/\s+/g, " ");
  if (query.length >= 2) {
    await db.insert(searchHistoryTable).values({ userId, query });
    // Keep the newest entries only.
    await db.execute(sql`
      DELETE FROM ${searchHistoryTable} WHERE user_id = ${userId} AND id NOT IN (
        SELECT id FROM ${searchHistoryTable} WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT ${HISTORY_CAP}
      )
    `);
  }
  res.json({ ok: true });
});

router.delete("/search/history", async (req, res) => {
  await db.delete(searchHistoryTable).where(eq(searchHistoryTable.userId, uid(req)));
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
  await db.insert(searchPinsTable).values({ userId, queryNorm: normalizeQuery(body.query), dialId: body.dialId }).onConflictDoNothing();
  res.json({ ok: true });
});

router.delete("/search/pins", async (req, res) => {
  const q = validate(UnpinSearchResultQueryParams, req.query, res);
  if (!q) return;
  await db
    .delete(searchPinsTable)
    .where(and(eq(searchPinsTable.userId, uid(req)), eq(searchPinsTable.queryNorm, normalizeQuery(q.query)), eq(searchPinsTable.dialId, q.dialId)));
  res.json({ ok: true });
});

// ---------------------------------------------------------------- blocked domains

function cleanDomain(v: string): string {
  return v.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
}

router.get("/search/blocked-domains", async (req, res) => {
  const rows = await db
    .select({ domain: searchBlockedDomainsTable.domain })
    .from(searchBlockedDomainsTable)
    .where(eq(searchBlockedDomainsTable.userId, uid(req)))
    .orderBy(desc(searchBlockedDomainsTable.createdAt));
  res.json(rows.map((r) => r.domain));
});

router.post("/search/blocked-domains", async (req, res) => {
  const body = validate(BlockSearchDomainBody, req.body, res);
  if (!body) return;
  const domain = cleanDomain(body.domain);
  if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(domain) && domain !== "localhost") {
    res.status(400).json({ error: "That doesn't look like a domain" });
    return;
  }
  await db.insert(searchBlockedDomainsTable).values({ userId: uid(req), domain }).onConflictDoNothing();
  res.json({ ok: true });
});

router.delete("/search/blocked-domains/:domain", async (req, res) => {
  await db
    .delete(searchBlockedDomainsTable)
    .where(and(eq(searchBlockedDomainsTable.userId, uid(req)), eq(searchBlockedDomainsTable.domain, cleanDomain(String(req.params.domain)))));
  res.json({ ok: true });
});

export default router;

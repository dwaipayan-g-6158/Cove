import { Router, type IRouter } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, groupsTable, searchBlockedDomainsTable, searchHistoryTable, searchPinsTable } from "@workspace/db";
import {
  AddSearchHistoryBody, BlockSearchDomainBody, ListSearchHistoryQueryParams, PinSearchResultBody, SearchDialsQueryParams,
  UnpinSearchResultQueryParams,
} from "@workspace/api-zod";
import { unlockTokenOf, validate } from "../lib/http";
import { hiddenGroupIds, ownedDialIds, serializeDials } from "../lib/library";
import { normalizeQuery, parseQuery } from "../lib/search";
import { indexStatus, runSearch } from "../lib/searchIndex";
import { uid } from "../middlewares/auth";

const router: IRouter = Router();
const HISTORY_CAP = 200;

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

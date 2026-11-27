import { Router, type IRouter } from "express";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { activityTable, collectionItemsTable, collectionsTable, db, dialsTable, groupsTable, type Dial } from "@workspace/db";
import { ListActivityQueryParams, RenameTagBody, SearchDialsQueryParams } from "@workspace/api-zod";
import { cleanTags, unlockTokenOf, validate } from "../lib/http";
import { hiddenGroupIds, serializeDials, visibleDialFilter } from "../lib/library";
import { parseQuery, rankDials } from "../lib/search";
import { uid } from "../middlewares/auth";

const router: IRouter = Router();
const DAY = 86_400_000;

export async function loadVisibleDials(userId: string, unlockToken: string | null): Promise<{ dials: Dial[]; hidden: number[] }> {
  const hidden = await hiddenGroupIds(userId, unlockToken);
  const dials = await db
    .select()
    .from(dialsTable)
    .where(and(eq(dialsTable.userId, userId), visibleDialFilter(hidden)));
  return { dials, hidden };
}

function countBy<T>(items: T[], key: (t: T) => string | string[] | null | undefined) {
  const m = new Map<string, number>();
  for (const it of items) {
    const k = key(it);
    if (k === null || k === undefined) continue;
    for (const v of Array.isArray(k) ? k : [k]) if (v) m.set(v, (m.get(v) ?? 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, count]) => ({ value, count }));
}

router.get("/search", async (req, res) => {
  const q = validate(SearchDialsQueryParams, req.query, res);
  if (!q) return;
  const userId = uid(req);
  const { dials } = await loadVisibleDials(userId, unlockTokenOf(req));
  const parsed = parseQuery(q.q);
  let groupIds: number[] | null = null;
  if (parsed.group) {
    const groups = await db.select({ id: groupsTable.id, name: groupsTable.name }).from(groupsTable).where(eq(groupsTable.userId, userId));
    const needle = parsed.group.toLowerCase();
    const exact = groups.filter((g) => g.name.toLowerCase() === needle);
    groupIds = (exact.length ? exact : groups.filter((g) => g.name.toLowerCase().includes(needle))).map((g) => g.id);
  }
  const ranked = rankDials(dials, parsed, groupIds).slice(0, q.limit ?? 20);
  const serialized = await serializeDials(ranked.map((r) => r.dial));
  res.json({
    query: q.q,
    text: parsed.text,
    filters: parsed.filters,
    results: ranked.map((r, i) => ({ dial: serialized[i]!, score: r.score, matchedOn: r.matchedOn })),
  });
});

router.get("/library/facets", async (req, res) => {
  const userId = uid(req);
  const { dials, hidden } = await loadVisibleDials(userId, unlockTokenOf(req));
  const groups = await db
    .select({ id: groupsTable.id, name: groupsTable.name })
    .from(groupsTable)
    .where(eq(groupsTable.userId, userId))
    .orderBy(asc(groupsTable.position));
  const groupCounts = new Map(countBy(dials, (d) => (d.groupId === null ? null : String(d.groupId))).map((c) => [c.value, c.count]));
  const collections = await db
    .select({ id: collectionsTable.id, name: collectionsTable.name })
    .from(collectionsTable)
    .where(eq(collectionsTable.userId, userId))
    .orderBy(asc(collectionsTable.name));
  const visibleIds = new Set(dials.map((d) => d.id));
  const items = collections.length
    ? await db
        .select({ collectionId: collectionItemsTable.collectionId, dialId: collectionItemsTable.dialId })
        .from(collectionItemsTable)
        .innerJoin(collectionsTable, eq(collectionsTable.id, collectionItemsTable.collectionId))
        .where(eq(collectionsTable.userId, userId))
    : [];
  const colCounts = new Map<number, number>();
  for (const it of items) if (visibleIds.has(it.dialId)) colCounts.set(it.collectionId, (colCounts.get(it.collectionId) ?? 0) + 1);
  res.json({
    tags: countBy(dials, (d) => d.tags),
    categories: countBy(dials, (d) => d.category),
    contentTypes: countBy(dials, (d) => d.contentType),
    domains: countBy(dials, (d) => d.domain).slice(0, 60),
    health: countBy(dials, (d) => d.healthStatus),
    groups: groups
      .filter((g) => !hidden.includes(g.id))
      .map((g) => ({ value: String(g.id), label: g.name, count: groupCounts.get(String(g.id)) ?? 0 })),
    collections: collections.map((c) => ({ value: String(c.id), label: c.name, count: colCounts.get(c.id) ?? 0 })),
  });
});

router.get("/library/summary", async (req, res) => {
  const userId = uid(req);
  const { dials } = await loadVisibleDials(userId, unlockTokenOf(req));
  const weekAgo = new Date(Date.now() - 7 * DAY);
  const [counts] = (
    await db.execute<{ groups: number; collections: number; visits: number }>(sql`
      SELECT
        (SELECT count(*)::int FROM groups WHERE user_id = ${userId}) AS groups,
        (SELECT count(*)::int FROM collections WHERE user_id = ${userId}) AS collections,
        (SELECT count(*)::int FROM activity WHERE user_id = ${userId} AND kind = 'visited' AND created_at >= ${weekAgo}) AS visits
    `)
  ).rows;
  const tagCounts = countBy(dials, (d) => d.tags);
  const recentlyAdded = [...dials].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 8);
  const mostVisited = dials
    .filter((d) => d.visitCount > 0)
    .sort((a, b) => b.visitCount - a.visitCount)
    .slice(0, 8);
  const [ra, mv] = await Promise.all([serializeDials(recentlyAdded), serializeDials(mostVisited)]);
  res.json({
    totalDials: dials.length,
    totalGroups: Number(counts?.groups ?? 0),
    totalCollections: Number(counts?.collections ?? 0),
    totalTags: tagCounts.length,
    addedThisWeek: dials.filter((d) => d.createdAt >= weekAgo).length,
    visitsThisWeek: Number(counts?.visits ?? 0),
    healthIssues: dials.filter((d) => ["broken", "redirected", "timeout"].includes(d.healthStatus)).length,
    pendingEnrichment: dials.filter((d) => d.enrichmentStatus === "pending" || d.enrichmentStatus === "processing").length,
    topDomains: countBy(dials, (d) => d.domain).slice(0, 8),
    topTags: tagCounts.slice(0, 12),
    recentlyAdded: ra,
    mostVisited: mv,
  });
});

router.get("/library/activity", async (req, res) => {
  const q = validate(ListActivityQueryParams, req.query, res);
  if (!q) return;
  const rows = await db
    .select()
    .from(activityTable)
    .where(eq(activityTable.userId, uid(req)))
    .orderBy(desc(activityTable.createdAt), desc(activityTable.id))
    .limit(q.limit ?? 30);
  res.json(rows.map((r) => ({ id: r.id, kind: r.kind, message: r.message, dialId: r.dialId, createdAt: r.createdAt })));
});

router.get("/tags", async (req, res) => {
  const { dials } = await loadVisibleDials(uid(req), unlockTokenOf(req));
  res.json(countBy(dials, (d) => d.tags));
});

router.post("/tags/rename", async (req, res) => {
  const body = validate(RenameTagBody, req.body, res);
  if (!body) return;
  const from = body.from.trim().toLowerCase();
  const [to] = cleanTags([body.to]);
  if (!to) {
    res.status(400).json({ error: "The new tag name is empty." });
    return;
  }
  const updated = await db
    .update(dialsTable)
    .set({ tags: sql`ARRAY(SELECT DISTINCT unnest(array_replace(${dialsTable.tags}, ${from}, ${to})))` })
    .where(and(eq(dialsTable.userId, uid(req)), sql`${from} = ANY(${dialsTable.tags})`))
    .returning({ id: dialsTable.id });
  res.json({ affected: updated.length, jobId: null });
});

// ---------------------------------------------------------------- rediscover

/** Stable per-day shuffle so Rediscover changes daily but not on every refresh. */
function dailyShuffle<T extends { id: number }>(items: T[], seed: string): T[] {
  const hash = (n: number) => {
    let h = 2166136261;
    for (const ch of `${seed}:${n}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return h >>> 0;
  };
  return [...items].sort((a, b) => hash(a.id) - hash(b.id));
}

router.get("/rediscover", async (req, res) => {
  const { dials } = await loadVisibleDials(uid(req), unlockTokenOf(req));
  const now = Date.now();
  const today = new Date();
  const seed = today.toISOString().slice(0, 10);
  const usable = dials.filter((d) => d.healthStatus !== "broken");

  const forgotten = dailyShuffle(
    usable.filter((d) => d.visitCount > 0 && d.lastVisitedAt && now - d.lastVisitedAt.getTime() > 60 * DAY),
    seed,
  ).slice(0, 12);
  const neverOpened = dailyShuffle(
    usable.filter((d) => d.visitCount === 0 && now - d.createdAt.getTime() > 3 * DAY),
    seed,
  ).slice(0, 12);
  const onThisDay = usable
    .filter(
      (d) =>
        d.createdAt.getMonth() === today.getMonth() &&
        d.createdAt.getDate() === today.getDate() &&
        d.createdAt.getFullYear() < today.getFullYear(),
    )
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .slice(0, 12);

  const byTag = new Map<string, Dial[]>();
  for (const d of dials) for (const t of d.tags) byTag.set(t, [...(byTag.get(t) ?? []), d]);
  const topics = [...byTag.entries()]
    .filter(([, list]) => list.length >= 3)
    .map(([tag, list]) => {
      const times = list.map((d) => d.createdAt.getTime()).sort((a, b) => a - b);
      const recentCount = times.filter((t) => now - t <= 90 * DAY).length;
      const midCount = times.filter((t) => now - t > 90 * DAY && now - t <= 180 * DAY).length;
      const oldCount = times.filter((t) => now - t > 180 * DAY).length;
      const last = times[times.length - 1]!;
      let trend: "rising" | "steady" | "returning" | "fading" = "steady";
      if (recentCount >= 2 && oldCount > 0 && midCount === 0) trend = "returning";
      else if (recentCount >= 3 && recentCount / list.length >= 0.5) trend = "rising";
      else if (recentCount === 0 && now - last > 180 * DAY) trend = "fading";
      return {
        tag,
        count: list.length,
        recentCount,
        trend,
        firstSavedAt: new Date(times[0]!),
        lastSavedAt: new Date(last),
        dials: [...list].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 6),
      };
    })
    .sort((a, b) => b.recentCount - a.recentCount || b.count - a.count)
    .slice(0, 10);

  const [f, n, o] = await Promise.all([serializeDials(forgotten), serializeDials(neverOpened), serializeDials(onThisDay)]);
  const topicsOut = await Promise.all(topics.map(async (t) => ({ ...t, dials: await serializeDials(t.dials) })));
  res.json({ forgotten: f, neverOpened: n, onThisDay: o, topics: topicsOut });
});

export default router;

import { Router, type IRouter } from "express";
import {
  T,
  collections as collectionsRepo,
  currentStore,
  dials as dialsRepo,
  q as zq,
} from "@workspace/datastore";
import { ListActivityQueryParams, RenameTagBody } from "@workspace/api-zod";
import { cleanTags, unlockTokenOf, validate } from "../lib/http";
import { hiddenGroupIds, isVisible, serializeDials, type Dial } from "../lib/library";
import { queueIndex } from "../lib/searchIndex";
import { uid } from "../middlewares/auth";

const router: IRouter = Router();
const DAY = 86_400_000;

export async function loadVisibleDials(userId: string, unlockToken: string | null): Promise<{ dials: Dial[]; hidden: string[] }> {
  const hidden = await hiddenGroupIds(userId, unlockToken);
  const dials = (await dialsRepo.listForUser(currentStore(), userId)).filter((d) => isVisible(d, hidden));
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

router.get("/library/facets", async (req, res) => {
  const userId = uid(req);
  const st = currentStore();
  const { dials, hidden } = await loadVisibleDials(userId, unlockTokenOf(req));
  const groups = (await st.select(T.groups, `user_key = ${zq(userId)}`))
    .map((g) => ({ id: String(g.id), name: String(g.group_name ?? ""), position: Number(g.position ?? 0) }))
    .sort((a, b) => a.position - b.position);
  const groupCounts = new Map(countBy(dials, (d) => d.groupId).map((c) => [c.value, c.count]));
  const collections = (await collectionsRepo.list(st, userId)).sort((a, b) => a.name.localeCompare(b.name));
  const visibleIds = new Set(dials.map((d) => d.id));
  const items = collections.length ? await collectionsRepo.items(st, userId, { collectionIds: collections.map((c) => c.id) }) : [];
  const colCounts = new Map<string, number>();
  for (const it of items) if (visibleIds.has(it.dialId)) colCounts.set(it.collectionId, (colCounts.get(it.collectionId) ?? 0) + 1);
  res.json({
    tags: countBy(dials, (d) => d.tags),
    categories: countBy(dials, (d) => d.category),
    contentTypes: countBy(dials, (d) => d.contentType),
    domains: countBy(dials, (d) => d.domain).slice(0, 60),
    health: countBy(dials, (d) => d.healthStatus),
    groups: groups
      .filter((g) => !hidden.includes(g.id))
      .map((g) => ({ value: g.id, label: g.name, count: groupCounts.get(g.id) ?? 0 })),
    collections: collections.map((c) => ({ value: c.id, label: c.name, count: colCounts.get(c.id) ?? 0 })),
  });
});

router.get("/library/summary", async (req, res) => {
  const userId = uid(req);
  const st = currentStore();
  const { dials } = await loadVisibleDials(userId, unlockTokenOf(req));
  const weekAgo = new Date(Date.now() - 7 * DAY);
  const [totalGroups, totalCollections, visits] = await Promise.all([
    st.count(T.groups, `user_key = ${zq(userId)}`),
    st.count(T.collections, `user_key = ${zq(userId)}`),
    st.select(T.activity, `user_key = ${zq(userId)} AND kind = 'visited'`).then(
      (rows) => rows.filter((r) => new Date(String(r.created_at)) >= weekAgo).length,
    ),
  ]);
  const tagCounts = countBy(dials, (d) => d.tags);
  const recentlyAdded = [...dials].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 8);
  const mostVisited = dials
    .filter((d) => d.visitCount > 0)
    .sort((a, b) => b.visitCount - a.visitCount)
    .slice(0, 8);
  const [ra, mv] = await Promise.all([serializeDials(recentlyAdded), serializeDials(mostVisited)]);
  res.json({
    totalDials: dials.length,
    totalGroups,
    totalCollections,
    totalTags: tagCounts.length,
    addedThisWeek: dials.filter((d) => d.createdAt >= weekAgo).length,
    visitsThisWeek: visits,
    healthIssues: dials.filter((d) => ["broken", "redirected", "timeout"].includes(d.healthStatus)).length,
    pendingEnrichment: dials.filter((d) => d.enrichmentStatus === "pending" || d.enrichmentStatus === "processing").length,
    topDomains: countBy(dials, (d) => d.domain).slice(0, 8),
    topTags: tagCounts.slice(0, 12),
    recentlyAdded: ra,
    mostVisited: mv,
  });
});

router.get("/library/activity", async (req, res) => {
  const query = validate(ListActivityQueryParams, req.query, res);
  if (!query) return;
  const rows = (await currentStore().select(T.activity, `user_key = ${zq(uid(req))}`))
    .map((r) => ({
      id: String(r.id),
      kind: String(r.kind),
      message: String(r.message ?? ""),
      dialId: r.dial_id == null || r.dial_id === "" ? null : String(r.dial_id),
      createdAt: new Date(String(r.created_at)),
    }))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (BigInt(b.id) > BigInt(a.id) ? 1 : -1))
    .slice(0, query.limit ?? 30);
  res.json(rows);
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
  const userId = uid(req);
  const st = currentStore();
  const affected = (await dialsRepo.listForUser(st, userId)).filter((d) => d.tags.includes(from));
  for (const d of affected) {
    await dialsRepo.update(st, d.id, { tags: [...new Set(d.tags.map((t) => (t === from ? to : t)))] });
  }
  if (affected.length) queueIndex(userId, affected.map((d) => d.id));
  res.json({ affected: affected.length, jobId: null });
});

// ---------------------------------------------------------------- rediscover

/** Stable per-day shuffle so Rediscover changes daily but not on every refresh. */
function dailyShuffle<T extends { id: string }>(items: T[], seed: string): T[] {
  const hash = (n: string) => {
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

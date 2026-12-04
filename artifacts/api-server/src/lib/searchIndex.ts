import { and, eq, gte, inArray, isNotNull, isNull, lt, sql, type SQL } from "drizzle-orm";
import { db, dialPassagesTable, dialsTable, searchBlockedDomainsTable, searchPinsTable, type Dial } from "@workspace/db";
import { cosine, embed, embeddingsEnabled, embedQuery } from "./embeddings";
import { createRunner } from "./jobs";
import { logger } from "./logger";
import {
  applyFilters, bestPassage, boost, detectLang, normalizeQuery, positiveTokens, rankDials, snippet, sortResults, splitPassages,
  widenOptions, words, type ParsedQuery, type ScoredDial,
} from "./search";
import { visibleDialFilter } from "./library";

const indexRunner = createRunner(2);

/** Rebuild one dial's passages (and embeddings when configured). Safe to call repeatedly. */
export async function indexDial(dialId: number): Promise<void> {
  const [d] = await db.select().from(dialsTable).where(eq(dialsTable.id, dialId));
  if (!d) return;
  const summary = [d.title, d.description, d.notes, d.tags.join(", ")].filter(Boolean).join(". ");
  const rows: Array<{ ord: number; heading: string | null; text: string; charStart: number }> = [
    { ord: 0, heading: null, text: summary.slice(0, 1200) || d.url, charStart: -1 },
    ...splitPassages(d.pageText).map((p, i) => ({ ord: i + 1, heading: null, text: p.text, charStart: p.charStart })),
  ];
  let vectors: number[][] | null = null;
  if (embeddingsEnabled()) {
    try {
      vectors = await embed(rows.map((r) => r.text));
    } catch (err) {
      logger.warn({ err, dialId }, "Embedding failed; keyword search still works");
    }
  }
  const lang = detectLang(d.pageText) ?? detectLang(`${d.title} ${d.description ?? ""}`);
  await db.transaction(async (tx) => {
    await tx.delete(dialPassagesTable).where(eq(dialPassagesTable.dialId, dialId));
    await tx.insert(dialPassagesTable).values(rows.map((r, i) => ({ ...r, dialId, userId: d.userId, embedding: vectors?.[i] ?? null })));
    if (lang !== d.lang) await tx.update(dialsTable).set({ lang }).where(eq(dialsTable.id, dialId));
  });
}

export function queueIndex(dialIds: number[]): void {
  for (const id of dialIds) {
    indexRunner.push(async () => {
      try {
        await indexDial(id);
      } catch (err) {
        logger.warn({ err, dialId: id }, "Search indexing failed");
      }
    });
  }
}

/** On boot: index dials that have no passages yet, or lack embeddings now that they're configured. */
export async function backfillSearchIndex(): Promise<void> {
  const missing = await db
    .select({ id: dialsTable.id })
    .from(dialsTable)
    .where(sql`NOT EXISTS (SELECT 1 FROM ${dialPassagesTable} p WHERE p.dial_id = ${dialsTable.id})`);
  let unembedded: { id: number }[] = [];
  if (embeddingsEnabled()) {
    unembedded = await db
      .selectDistinct({ id: dialPassagesTable.dialId })
      .from(dialPassagesTable)
      .where(isNull(dialPassagesTable.embedding));
  }
  const ids = [...new Set([...missing, ...unembedded].map((r) => r.id))];
  if (ids.length) {
    logger.info({ count: ids.length }, "Building search index");
    queueIndex(ids);
  }
}

export async function indexStatus(userId: string) {
  const [row] = await db.execute<{ total: number; indexed: number; embedded: number }>(sql`
    SELECT
      (SELECT count(*)::int FROM dials WHERE user_id = ${userId}) AS total,
      (SELECT count(DISTINCT dial_id)::int FROM dial_passages WHERE user_id = ${userId}) AS indexed,
      (SELECT count(DISTINCT dial_id)::int FROM dial_passages WHERE user_id = ${userId} AND embedding IS NOT NULL) AS embedded
  `).then((r) => r.rows);
  return {
    semanticEnabled: embeddingsEnabled(),
    totalDials: Number(row?.total ?? 0),
    indexedDials: Number(row?.indexed ?? 0),
    embeddedDials: Number(row?.embedded ?? 0),
  };
}

// ---------------------------------------------------------------- query

/** Structured filters pushed into SQL so we only load candidate dials. */
function sqlFilters(parsed: ParsedQuery): SQL[] {
  const w: SQL[] = [];
  if (parsed.createdAfter) w.push(gte(dialsTable.createdAt, parsed.createdAfter));
  if (parsed.createdBefore) w.push(lt(dialsTable.createdAt, parsed.createdBefore));
  if (parsed.year) w.push(sql`extract(year from ${dialsTable.createdAt}) = ${parsed.year}`);
  if (parsed.site) w.push(sql`${dialsTable.domain} ILIKE ${`%${parsed.site.replace(/[%_\\]/g, "")}%`}`);
  if (parsed.pinned) w.push(eq(dialsTable.pinned, true));
  if (parsed.health) w.push(eq(dialsTable.healthStatus, parsed.health));
  if (parsed.neverOpened) w.push(eq(dialsTable.visitCount, 0));
  if (parsed.lang) w.push(eq(dialsTable.lang, parsed.lang));
  if (parsed.has.includes("note")) w.push(sql`coalesce(btrim(${dialsTable.notes}), '') <> ''`);
  if (parsed.has.includes("tag")) w.push(sql`cardinality(${dialsTable.tags}) > 0`);
  if (parsed.has.includes("content")) w.push(isNotNull(dialsTable.pageText));
  return w;
}

export interface SearchHit extends ScoredDial {
  passage: { text: string; heading: string | null; charStart: number } | null;
  searchPinned: boolean;
}

export interface SearchOutcome {
  hits: SearchHit[];
  semantic: boolean;
  widen: Array<{ label: string; query: string }>;
}

const RRF_K = 60;
const SEMANTIC_MIN = 0.3;

export async function runSearch(opts: {
  userId: string;
  raw: string;
  parsed: ParsedQuery;
  hidden: number[];
  groupIds: number[] | null;
  limit: number;
  now?: Date;
}): Promise<SearchOutcome> {
  const { userId, raw, parsed, hidden, groupIds, limit } = opts;
  const now = opts.now ?? new Date();
  const [blocked, pins] = await Promise.all([
    db.select({ domain: searchBlockedDomainsTable.domain }).from(searchBlockedDomainsTable).where(eq(searchBlockedDomainsTable.userId, userId)),
    db
      .select({ dialId: searchPinsTable.dialId })
      .from(searchPinsTable)
      .where(and(eq(searchPinsTable.userId, userId), eq(searchPinsTable.queryNorm, normalizeQuery(raw)))),
  ]);
  const blockedSet = blocked.map((b) => b.domain);
  const isBlocked = (d: Dial) => blockedSet.some((b) => d.domain === b || d.domain.endsWith(`.${b}`));

  const candidates = (
    await db
      .select()
      .from(dialsTable)
      .where(and(eq(dialsTable.userId, userId), visibleDialFilter(hidden), ...sqlFilters(parsed)))
  ).filter((d) => !isBlocked(d));

  const keyword = rankDials(candidates, parsed, groupIds, now);

  // Meaning-based matches over passage embeddings, fused with keyword ranks (reciprocal rank fusion).
  const queryText = parsed.clauses.flat().map((t) => t.value).join(" ");
  const qv = queryText && !parsed.sort ? await embedQuery(queryText) : null;
  let semantic = false;
  let fused: ScoredDial[] = keyword;
  const semPassage = new Map<number, { text: string; charStart: number }>();
  if (qv) {
    const allowed = applyFilters(candidates, parsed, groupIds);
    const allowedIds = new Map(allowed.map((d) => [d.id, d]));
    const passages = allowedIds.size
      ? await db
          .select({ dialId: dialPassagesTable.dialId, text: dialPassagesTable.text, charStart: dialPassagesTable.charStart, embedding: dialPassagesTable.embedding })
          .from(dialPassagesTable)
          .where(and(eq(dialPassagesTable.userId, userId), isNotNull(dialPassagesTable.embedding), inArray(dialPassagesTable.dialId, [...allowedIds.keys()])))
      : [];
    const bestSim = new Map<number, number>();
    for (const p of passages) {
      const s = cosine(qv, p.embedding!);
      if (s > (bestSim.get(p.dialId) ?? -1)) {
        bestSim.set(p.dialId, s);
        if (p.charStart >= 0) semPassage.set(p.dialId, { text: p.text, charStart: p.charStart });
        else semPassage.delete(p.dialId);
      }
    }
    // Respect exclusions: a semantic hit must not contain an excluded word.
    const excludedIds = new Set<number>();
    if (parsed.exclude.length) {
      const keepIds = new Set(rankDials(allowed, { ...parsed, clauses: [] }, groupIds, now).map((r) => r.dial.id));
      for (const id of allowedIds.keys()) if (!keepIds.has(id)) excludedIds.add(id);
    }
    const semRanked = [...bestSim.entries()]
      .filter(([id, s]) => s >= SEMANTIC_MIN && !excludedIds.has(id))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 100);
    if (semRanked.length) {
      semantic = true;
      const score = new Map<number, number>();
      const matched = new Map<number, string[]>();
      keyword.forEach((r, i) => {
        score.set(r.dial.id, 1 / (RRF_K + i + 1));
        matched.set(r.dial.id, r.matchedOn);
      });
      semRanked.forEach(([id], i) => {
        score.set(id, (score.get(id) ?? 0) + 1 / (RRF_K + i + 1));
        if (!matched.has(id)) matched.set(id, ["meaning"]);
      });
      fused = sortResults(
        [...score.entries()].map(([id, s]) => {
          const dial = allowedIds.get(id)!;
          return { dial, score: Math.round((s * 1000 + boost(dial, now) * 0.5) * 100) / 100, matchedOn: matched.get(id)! };
        }),
        parsed.sort,
      );
    }
  }

  // Pinned-for-this-query results go first, in pin order.
  const pinIds = pins.map((p) => p.dialId);
  if (pinIds.length) {
    const byId = new Map(candidates.map((d) => [d.id, d]));
    const pinned = pinIds.map((id) => byId.get(id)).filter((d): d is Dial => !!d);
    const rest = fused.filter((r) => !pinIds.includes(r.dial.id));
    const fromFused = new Map(fused.map((r) => [r.dial.id, r]));
    fused = [...pinned.map((d) => fromFused.get(d.id) ?? { dial: d, score: 0, matchedOn: [] }), ...rest];
  }

  const tokens = positiveTokens(parsed);
  const hits: SearchHit[] = fused.slice(0, limit).map((r) => {
    const kw = bestPassage(r.dial, parsed);
    const sem = semPassage.get(r.dial.id);
    const passage = kw
      ? { text: kw.text, heading: null, charStart: kw.charStart }
      : sem
        ? { text: snippet(sem.text, tokens.length ? tokens : words(queryText)), heading: null, charStart: sem.charStart }
        : null;
    return { ...r, passage, searchPinned: pinIds.includes(r.dial.id) };
  });

  const widen = hits.length < 3 ? widenOptions(raw, parsed) : [];
  return { hits, semantic, widen };
}

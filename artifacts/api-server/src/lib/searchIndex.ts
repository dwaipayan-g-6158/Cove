import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, sql, type SQL } from "drizzle-orm";
import {
  db, dialPassagesTable, dialSearchTable, dialsTable, groupsTable, searchBlockedDomainsTable, searchPinsTable, searchSelectionsTable, type Dial,
} from "@workspace/db";
import { cosine, embed, embeddingsEnabled, embedQuery } from "./embeddings";
import { createRunner } from "./jobs";
import { logger } from "./logger";
import {
  applyFilters, bestPassage, boost, candidateTokens, detectLang, learnedBoost, normalizeQuery, parseQuery, positiveTokens, rankDials, snippet,
  sortResults, splitPassages, widenOptions, words, type ParsedQuery, type ScoredDial,
} from "./search";
import { visibleDialFilter } from "./library";

const indexRunner = createRunner(2);

/** Libraries bigger than this are searched through the database index instead of being loaded whole. */
const NARROW_ABOVE = Number(process.env["COVE_SEARCH_NARROW_ABOVE"] ?? 1500);
const CANDIDATE_LIMIT = 400;

let trigramReady = false;

/**
 * Create the optional fuzzy-match extension and its indexes. Search works without it (typo matching
 * on very large libraries then relies on the on-device tier), so failures only log a warning.
 */
export async function ensureSearchExtensions(): Promise<void> {
  try {
    await db.execute(sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS dials_title_trgm_idx ON dials USING gin (title gin_trgm_ops)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS dials_domain_trgm_idx ON dials USING gin (domain gin_trgm_ops)`);
    trigramReady = true;
  } catch (err) {
    trigramReady = false;
    logger.warn({ err }, "pg_trgm is unavailable; fuzzy matching on very large libraries is limited");
  }
}

/** Text for the full-text index: words only (so "docs.google.com" becomes "docs google com"). */
function ftsText(s: string | null | undefined): string {
  return words(s).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean).join(" ");
}

function initialsOf(...parts: Array<string | null | undefined>): string {
  return parts.map((p) => words(p).map((w) => w[0]).join("")).filter(Boolean).join(" ");
}

/** Write one dial's weighted full-text document. */
async function writeSearchDoc(d: Dial): Promise<void> {
  const a = ftsText(d.title);
  const b = ftsText(`${d.domain} ${d.tags.join(" ")} ${d.category ?? ""} ${d.contentType ?? ""}`);
  const c = ftsText(`${d.notes ?? ""} ${d.description ?? ""} ${d.url.replace(/^https?:\/\//i, "")}`);
  const e = ftsText((d.pageText ?? "").slice(0, 20_000));
  const initials = initialsOf(d.title, d.domain, d.tags.join(" "));
  await db.execute(sql`
    INSERT INTO dial_search (dial_id, doc, initials, updated_at)
    VALUES (
      ${d.id},
      setweight(to_tsvector('simple', ${a}), 'A') || setweight(to_tsvector('simple', ${b}), 'B')
        || setweight(to_tsvector('simple', ${c}), 'C') || setweight(to_tsvector('simple', ${e}), 'D'),
      ${initials},
      now()
    )
    ON CONFLICT (dial_id) DO UPDATE SET doc = EXCLUDED.doc, initials = EXCLUDED.initials, updated_at = now()
  `);
}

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
  await writeSearchDoc(d);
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
  await ensureSearchExtensions();
  const missing = await db
    .select({ id: dialsTable.id })
    .from(dialsTable)
    .where(
      sql`NOT EXISTS (SELECT 1 FROM ${dialPassagesTable} p WHERE p.dial_id = ${dialsTable.id})
        OR NOT EXISTS (SELECT 1 FROM ${dialSearchTable} s WHERE s.dial_id = ${dialsTable.id})`,
    );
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

// ---------------------------------------------------------------- narrowing (big libraries)

type Selection = { dialId: number; queryNorm: string; count: number; lastAt: Date };

async function loadSelections(userId: string, normQ: string): Promise<Selection[]> {
  const like = `${normQ.replace(/[\\%_]/g, "\\$&")}%`;
  return db
    .select({ dialId: searchSelectionsTable.dialId, queryNorm: searchSelectionsTable.queryNorm, count: searchSelectionsTable.count, lastAt: searchSelectionsTable.lastAt })
    .from(searchSelectionsTable)
    .where(and(eq(searchSelectionsTable.userId, userId), sql`${searchSelectionsTable.queryNorm} LIKE ${like}`))
    .orderBy(desc(searchSelectionsTable.lastAt))
    .limit(200);
}

function applyLearned(ranked: ScoredDial[], learned: Selection[], normQ: string, now: Date): ScoredDial[] {
  const best = new Map<number, number>();
  for (const s of learned) {
    const b = learnedBoost(s.count, s.lastAt, s.queryNorm === normQ, now);
    if (b > (best.get(s.dialId) ?? 0)) best.set(s.dialId, b);
  }
  if (!best.size) return ranked;
  return sortResults(
    ranked.map((r) => {
      const b = best.get(r.dial.id);
      return b ? { ...r, score: Math.round((r.score + b) * 100) / 100, matchedOn: r.matchedOn.includes("history") ? r.matchedOn : [...r.matchedOn, "history"] } : r;
    }),
    undefined,
  );
}

/**
 * Candidate links for a big library, found with the database indexes instead of loading everything:
 * word-start matches in the full-text index, initials, substrings, fuzzy matches (pg_trgm), and links
 * you've opened for this query. The exact ranking is then done by `rankDials` on these few rows.
 */
async function narrowCandidates(o: { parsed: ParsedQuery; baseWhere: SQL | undefined; keepIds: number[] }): Promise<Dial[]> {
  const { parsed, baseWhere, keepIds } = o;
  const tokens = candidateTokens(parsed);
  if (!tokens.length) {
    // Only filters (and maybe exclusions): the most relevant links by the requested sort.
    const order = {
      visits: [desc(dialsTable.visitCount)],
      least_visits: [sql`${dialsTable.visitCount} ASC`],
      recent_visit: [sql`${dialsTable.lastVisitedAt} DESC NULLS LAST`],
      newest: [desc(dialsTable.createdAt)],
      oldest: [sql`${dialsTable.createdAt} ASC`],
    }[parsed.sort ?? "visits"] ?? [desc(dialsTable.visitCount)];
    return db.select().from(dialsTable).where(baseWhere).orderBy(...order).limit(CANDIDATE_LIMIT * 5);
  }

  const tsq = tokens.map((t) => `${t}:*`).join(" | ");
  const ors: SQL[] = [sql`${dialSearchTable.doc} @@ to_tsquery('simple', ${tsq})`];
  for (const t of tokens) {
    const safe = t.replace(/[\\%_]/g, "\\$&");
    if (t.length >= 2 && t.length <= 4) ors.push(sql`(${dialSearchTable.initials} LIKE ${`${safe}%`} OR ${dialSearchTable.initials} LIKE ${`% ${safe}%`})`);
    if (t.length >= 3) {
      ors.push(sql`${dialsTable.title} ILIKE ${`%${safe}%`}`, sql`${dialsTable.domain} ILIKE ${`%${safe}%`}`, sql`${dialsTable.url} ILIKE ${`%${safe}%`}`);
      if (trigramReady && t.length >= 4) ors.push(sql`${t}::text <% ${dialsTable.title}`, sql`${t}::text <% ${dialsTable.domain}`);
    }
  }
  if (keepIds.length) ors.push(inArray(dialsTable.id, keepIds));

  const rows = await db
    .select({ dial: dialsTable })
    .from(dialsTable)
    .leftJoin(dialSearchTable, eq(dialSearchTable.dialId, dialsTable.id))
    .where(and(baseWhere, sql`(${sql.join(ors, sql` OR `)})`))
    .orderBy(
      sql`coalesce(ts_rank_cd(${dialSearchTable.doc}, to_tsquery('simple', ${tsq}), 1), 0) DESC`,
      desc(dialsTable.visitCount),
    )
    .limit(CANDIDATE_LIMIT);
  return rows.map((r) => r.dial);
}

/** Links whose page text is close in meaning to the query, but weren't found by words. */
async function semanticExtras(userId: string, baseWhere: SQL | undefined, qv: number[], have: Set<number>): Promise<Dial[]> {
  const passages = await db
    .select({ dialId: dialPassagesTable.dialId, embedding: dialPassagesTable.embedding })
    .from(dialPassagesTable)
    .where(
      and(
        eq(dialPassagesTable.userId, userId),
        isNotNull(dialPassagesTable.embedding),
        inArray(dialPassagesTable.dialId, db.select({ id: dialsTable.id }).from(dialsTable).where(baseWhere)),
      ),
    );
  const best = new Map<number, number>();
  for (const p of passages) {
    const s = cosine(qv, p.embedding!);
    if (s > (best.get(p.dialId) ?? -1)) best.set(p.dialId, s);
  }
  const ids = [...best.entries()]
    .filter(([id, s]) => s >= SEMANTIC_MIN && !have.has(id))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 100)
    .map(([id]) => id);
  return ids.length ? db.select().from(dialsTable).where(and(baseWhere, inArray(dialsTable.id, ids))) : [];
}

/**
 * Text search for list views (the Library page and others): every link matching `raw` among the rows
 * already allowed by `where` (owner, hidden groups, other filters), best match first. Uses the same
 * parsing and ranking as Spotlight, so both agree.
 */
export async function rankedForList(userId: string, where: SQL | undefined, raw: string, now = new Date()): Promise<ScoredDial[]> {
  const parsed = parseQuery(raw, now);
  let groupIds: number[] | null = null;
  if (parsed.group) {
    const groups = await db.select({ id: groupsTable.id, name: groupsTable.name }).from(groupsTable).where(eq(groupsTable.userId, userId));
    const needle = parsed.group.toLowerCase();
    const exact = groups.filter((g) => g.name.toLowerCase() === needle);
    groupIds = (exact.length ? exact : groups.filter((g) => g.name.toLowerCase().includes(needle))).map((g) => g.id);
  }
  const base = and(where, ...sqlFilters(parsed));
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(dialsTable).where(base);
  const candidates = Number(n) > NARROW_ABOVE ? await narrowCandidates({ parsed, baseWhere: base, keepIds: [] }) : await db.select().from(dialsTable).where(base);
  return rankDials(candidates, parsed, groupIds, now);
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
  const normQ = normalizeQuery(raw);

  const queryText = parsed.clauses.flat().map((t) => t.value).join(" ");
  const qv = queryText && !parsed.sort ? await embedQuery(queryText) : null;

  // Links you opened from Spotlight for this query (or one that starts with it).
  const learned = normQ ? await loadSelections(userId, normQ) : [];

  const baseWhere = and(eq(dialsTable.userId, userId), visibleDialFilter(hidden), ...sqlFilters(parsed));
  const [{ n: libSize } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(dialsTable).where(baseWhere);
  const narrow = Number(libSize) > NARROW_ABOVE;

  let candidates: Dial[];
  if (!narrow) {
    candidates = await db.select().from(dialsTable).where(baseWhere);
  } else {
    // Links you opened for this query, and ones pinned to it, are always candidates.
    const keepIds = [...new Set([...learned.map((l) => l.dialId), ...pins.map((p) => p.dialId)])];
    candidates = await narrowCandidates({ parsed, baseWhere, keepIds });
    // Meaning-based hits that share no word with the query still need to be candidates.
    if (qv) {
      const extra = await semanticExtras(userId, baseWhere, qv, new Set(candidates.map((d) => d.id)));
      if (extra.length) candidates = [...candidates, ...extra];
    }
  }
  candidates = candidates.filter((d) => !isBlocked(d));

  let keyword = rankDials(candidates, parsed, groupIds, now);
  if (learned.length && !parsed.sort) keyword = applyLearned(keyword, learned, normQ, now);

  // Meaning-based matches over passage embeddings, fused with keyword ranks (reciprocal rank fusion).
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

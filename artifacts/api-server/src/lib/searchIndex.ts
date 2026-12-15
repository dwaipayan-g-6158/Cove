import { currentStore, dials as dialsRepo, q, searchRepo, T } from "@workspace/datastore";
import { cosine, embed, embeddingsEnabled, embedQuery } from "./embeddings";
import { createRunner } from "./jobs";
import { logger } from "./logger";
import {
  applyFilters, bestPassage, boost, detectLang, learnedBoost, normalizeQuery, parseQuery, positiveTokens, rankDials, snippet,
  sortResults, splitPassages, widenOptions, words, type ParsedQuery, type ScoredDial,
} from "./search";
import { isVisible, type Dial } from "./library";
import { runWithStore, type Store } from "@workspace/datastore";

// Data Store has no full-text index, so search loads the user's (visible) links and ranks them
// in memory with the same engine Spotlight uses. Passages and embeddings live in dial_passages.

const indexRunner = createRunner(2);

function initialsOf(...parts: Array<string | null | undefined>): string {
  return parts.map((p) => words(p).map((w) => w[0]).join("")).filter(Boolean).join(" ");
}

/** Rebuild one dial's passages (and embeddings when configured). Safe to call repeatedly. */
export async function indexDial(userId: string, dialId: string): Promise<void> {
  const st = currentStore();
  const d = await dialsRepo.owned(st, userId, dialId);
  if (!d) return;
  const summary = [d.title, d.description, d.notes, d.tags.join(", ")].filter(Boolean).join(". ");
  const rows = [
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
  await searchRepo.passages.replace(st, userId, dialId, rows.map((r, i) => ({ ...r, embedding: vectors?.[i] ?? null })));
  const lang = detectLang(d.pageText) ?? detectLang(`${d.title} ${d.description ?? ""}`);
  const initials = initialsOf(d.title, d.domain, d.tags.join(" "));
  if (lang !== d.lang || initials !== d.initials) await dialsRepo.update(st, dialId, { lang, initials });
}

/** Queue indexing. Runs in the background with the caller's Data Store connection. */
export function queueIndex(userId: string, dialIds: string[]): void {
  let st: Store;
  try {
    st = currentStore();
  } catch {
    return;
  }
  for (const id of dialIds) {
    indexRunner.push(() =>
      runWithStore(st, async () => {
        try {
          await indexDial(userId, id);
        } catch (err) {
          logger.warn({ err, dialId: id }, "Search indexing failed");
        }
      }),
    );
  }
}

/**
 * The links that still need indexing: those with no passages and, when embeddings are on, also those indexed before
 * a key was set (passages but no vectors). Links still enriching are skipped because enrichment re-indexes them
 * when it finishes.
 */
async function toIndex(st: Store, userId: string): Promise<string[]> {
  const [list, cov] = await Promise.all([dialsRepo.listForUser(st, userId), searchRepo.passages.coverage(st, userId)]);
  const done = embeddingsEnabled() ? cov.embedded : cov.indexed;
  return list.filter((d) => !done.has(d.id) && d.enrichmentStatus !== "pending" && d.enrichmentStatus !== "processing").map((d) => d.id);
}

/**
 * Boot backfill: queue every link toIndex finds (work lost when the server stopped mid-index, or links indexed
 * before an embeddings key was set). Runs inside runWithStore with the Self Client store.
 */
export async function backfillSearchIndex(): Promise<number> {
  const st = currentStore();
  const owners = [...new Set((await st.select(T.users, "user_key IS NOT NULL")).map((r) => String(r.user_key)))];
  let queued = 0;
  for (const userId of owners) {
    const missing = await toIndex(st, userId);
    if (missing.length) queueIndex(userId, missing);
    queued += missing.length;
  }
  if (queued) logger.info({ count: queued }, "Search index backfill queued");
  return queued;
}

/** "Index my links": queue everything toIndex finds for this user. Does nothing unless meaning-based search is set up. */
export async function reindexMissing(userId: string): Promise<number> {
  if (!embeddingsEnabled()) return 0;
  const ids = await toIndex(currentStore(), userId);
  if (ids.length) queueIndex(userId, ids);
  return ids.length;
}

export async function indexStatus(userId: string) {
  const st = currentStore();
  const [total, cov] = await Promise.all([dialsRepo.listForUser(st, userId).then((r) => r.length), searchRepo.passages.coverage(st, userId)]);
  return {
    semanticEnabled: embeddingsEnabled(),
    totalDials: total,
    indexedDials: cov.indexed.size,
    embeddedDials: cov.embedded.size,
  };
}

// ---------------------------------------------------------------- query helpers

/** Structured filters applied in memory (the Postgres version pushed these into SQL). */
function structuredFilter(parsed: ParsedQuery): (d: Dial) => boolean {
  const site = parsed.site?.toLowerCase();
  return (d) => {
    if (parsed.createdAfter && d.createdAt < parsed.createdAfter) return false;
    if (parsed.createdBefore && d.createdAt >= parsed.createdBefore) return false;
    if (parsed.year && d.createdAt.getUTCFullYear() !== parsed.year) return false;
    if (site && !d.domain.toLowerCase().includes(site)) return false;
    if (parsed.pinned && !d.pinned) return false;
    if (parsed.health && d.healthStatus !== parsed.health) return false;
    if (parsed.neverOpened && d.visitCount !== 0) return false;
    if (parsed.lang && d.lang !== parsed.lang) return false;
    if (parsed.has.includes("note") && !(d.notes ?? "").trim()) return false;
    if (parsed.has.includes("tag") && !d.tags.length) return false;
    if (parsed.has.includes("content") && !d.pageText) return false;
    return true;
  };
}

type Selection = searchRepo.SelectionRow;

function applyLearned(ranked: ScoredDial[], learned: Selection[], normQ: string, now: Date): ScoredDial[] {
  const best = new Map<string, number>();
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

async function groupIdsByName(userId: string, name: string): Promise<string[]> {
  const st = currentStore();
  const all = (await st.select(T.groups, `user_key = ${q(userId)}`)).map((r) => ({ id: String(r.id), name: String(r.group_name ?? "") }));
  const needle = name.toLowerCase();
  const exact = all.filter((g) => g.name.toLowerCase() === needle);
  return (exact.length ? exact : all.filter((g) => g.name.toLowerCase().includes(needle))).map((g) => g.id);
}

/**
 * Text search for list views: every link in `pool` (already filtered for owner, hidden groups and
 * other list filters) matching `raw`, best match first. Same parsing and ranking as Spotlight.
 */
export async function rankedForList(userId: string, pool: Dial[], raw: string, now = new Date()): Promise<ScoredDial[]> {
  const parsed = parseQuery(raw, now);
  const groupIds = parsed.group ? await groupIdsByName(userId, parsed.group) : null;
  return rankDials(pool.filter(structuredFilter(parsed)), parsed, groupIds, now);
}

export { groupIdsByName };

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
  hidden: string[];
  groupIds: string[] | null;
  limit: number;
  now?: Date;
}): Promise<SearchOutcome> {
  const { userId, raw, parsed, hidden, groupIds, limit } = opts;
  const now = opts.now ?? new Date();
  const st = currentStore();
  const normQ = normalizeQuery(raw);
  const [blockedSet, pinIds, allDials] = await Promise.all([
    searchRepo.blockedDomains.list(st, userId),
    normQ ? searchRepo.pins.forQuery(st, userId, normQ) : Promise.resolve([] as string[]),
    dialsRepo.listForUser(st, userId),
  ]);
  const isBlocked = (d: Dial) => blockedSet.some((b) => d.domain === b || d.domain.endsWith(`.${b}`));

  const queryText = parsed.clauses.flat().map((t) => t.value).join(" ");
  const qv = queryText && !parsed.sort ? await embedQuery(queryText) : null;

  // Links you opened from Spotlight for this query (or one that starts with it).
  const learned = normQ ? (await searchRepo.selections.list(st, userId)).filter((s) => s.queryNorm.startsWith(normQ)).slice(0, 200) : [];

  const keep = structuredFilter(parsed);
  const candidates = allDials.filter((d) => isVisible(d, hidden) && keep(d) && !isBlocked(d));

  let keyword = rankDials(candidates, parsed, groupIds, now);
  if (learned.length && !parsed.sort) keyword = applyLearned(keyword, learned, normQ, now);

  // Meaning-based matches over passage embeddings, fused with keyword ranks (reciprocal rank fusion).
  let semantic = false;
  let fused: ScoredDial[] = keyword;
  const semPassage = new Map<string, { text: string; charStart: number }>();
  if (qv) {
    const allowed = applyFilters(candidates, parsed, groupIds);
    const allowedIds = new Map(allowed.map((d) => [d.id, d]));
    const passages = allowedIds.size ? (await searchRepo.passages.forUser(st, userId)).filter((p) => p.embedding && allowedIds.has(p.dialId)) : [];
    const bestSim = new Map<string, number>();
    for (const p of passages) {
      const s = cosine(qv, p.embedding!);
      if (s > (bestSim.get(p.dialId) ?? -1)) {
        bestSim.set(p.dialId, s);
        if (p.charStart >= 0) semPassage.set(p.dialId, { text: p.text, charStart: p.charStart });
        else semPassage.delete(p.dialId);
      }
    }
    const excludedIds = new Set<string>();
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
      const score = new Map<string, number>();
      const matched = new Map<string, string[]>();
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

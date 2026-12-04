import type { Dial } from "@workspace/db";

// Spotlight search: natural-language phrases and key:value filters are pulled out of the query,
// then the rest is read as a small query language:
//   words            all must match (typo tolerant)
//   "exact phrase"   matched as written
//   a OR b, a | b    either one
//   -word, NOT word  must not appear (also -"phrase", -site:x, -tag:x)
// Pure functions only (no database access) so it can be unit tested and relevance scored.

export interface SearchFilter {
  key: string;
  value: string;
  label: string;
}

export interface Term {
  value: string;
  phrase: boolean;
}

/** A piece of the query that can be dropped to widen a search. */
export interface Removable {
  label: string;
  raw: string;
}

export interface ParsedQuery {
  text: string;
  filters: SearchFilter[];
  createdAfter?: Date;
  createdBefore?: Date;
  year?: number;
  site?: string;
  group?: string;
  tags: string[];
  contentType?: string;
  category?: string;
  sort?: "visits" | "recent_visit" | "least_visits" | "newest" | "oldest";
  neverOpened?: boolean;
  health?: string;
  pinned?: boolean;
  lang?: string;
  has: Array<"note" | "tag" | "description" | "content">;
  /** AND of clauses; each clause is an OR of terms. */
  clauses: Term[][];
  exclude: Term[];
  excludeSites: string[];
  excludeTags: string[];
  removable: Removable[];
}

const DAY = 86_400_000;
const NUM_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, twelve: 12 };
const UNIT_DAYS: Record<string, number> = { day: 1, week: 7, month: 30, year: 365 };
const HAS_ALIASES: Record<string, ParsedQuery["has"][number]> = {
  note: "note", notes: "note", tag: "tag", tags: "tag", description: "description", desc: "description", content: "content", text: "content",
};
const FILLER = new Set(["saved", "added", "link", "links", "bookmark", "bookmarks", "find", "my"]);

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function cleanSite(v: string): string {
  return v.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
}

export function normalizeQuery(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

export function parseQuery(raw: string, now = new Date()): ParsedQuery {
  let q = ` ${raw.trim()} `;
  const out: ParsedQuery = {
    text: "", filters: [], tags: [], has: [], clauses: [], exclude: [], excludeSites: [], excludeTags: [], removable: [],
  };
  const filter = (f: SearchFilter, rawText: string) => {
    out.filters.push(f);
    out.removable.push({ label: f.label, raw: rawText.trim() });
  };
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const m = q.match(re);
    if (m) {
      fn(m);
      q = q.replace(m[0], " ");
      return true;
    }
    return false;
  };

  // key:value filters (value may be quoted); a leading "-" excludes site/tag.
  const kv = /\s(-?)(group|site|domain|tag|year|type|category|cat|in|has|lang|is):(?:"([^"]+)"|(\S+))/i;
  let m: RegExpMatchArray | null;
  while ((m = q.match(kv))) {
    const neg = m[1] === "-";
    const key = m[2]!.toLowerCase();
    const value = (m[3] ?? m[4] ?? "").trim();
    const rawText = m[0];
    q = q.replace(m[0], " ");
    if (!value) continue;
    if (neg && (key === "site" || key === "domain")) {
      const s = cleanSite(value);
      out.excludeSites.push(s);
      filter({ key: "-site", value: s, label: `Not from ${s}` }, rawText);
    } else if (neg && key === "tag") {
      out.excludeTags.push(value.toLowerCase());
      filter({ key: "-tag", value: value.toLowerCase(), label: `Without tag ${value.toLowerCase()}` }, rawText);
    } else if (key === "group" || key === "in") {
      out.group = value;
      filter({ key: "group", value, label: `Group: ${value}` }, rawText);
    } else if (key === "site" || key === "domain") {
      out.site = cleanSite(value);
      filter({ key: "site", value: out.site, label: `Site: ${out.site}` }, rawText);
    } else if (key === "tag") {
      out.tags.push(value.toLowerCase());
      filter({ key: "tag", value: value.toLowerCase(), label: `Tag: ${value.toLowerCase()}` }, rawText);
    } else if (key === "year" && /^\d{4}$/.test(value)) {
      out.year = Number(value);
      filter({ key: "year", value, label: `Saved in ${value}` }, rawText);
    } else if (key === "type") {
      out.contentType = value;
      filter({ key: "type", value, label: `Type: ${value}` }, rawText);
    } else if (key === "category" || key === "cat") {
      out.category = value;
      filter({ key: "category", value, label: `Category: ${value}` }, rawText);
    } else if (key === "has" && HAS_ALIASES[value.toLowerCase()]) {
      const h = HAS_ALIASES[value.toLowerCase()]!;
      if (!out.has.includes(h)) out.has.push(h);
      filter({ key: "has", value: h, label: `Has ${h === "note" ? "a note" : h === "tag" ? "tags" : h}` }, rawText);
    } else if (key === "lang" && /^[a-z]{2}$/i.test(value)) {
      out.lang = value.toLowerCase();
      filter({ key: "lang", value: out.lang, label: `Language: ${out.lang}` }, rawText);
    } else if (key === "is") {
      const v = value.toLowerCase();
      if (v === "pinned") {
        out.pinned = true;
        filter({ key: "pinned", value: "true", label: "Pinned" }, rawText);
      } else if (v === "broken" || v === "dead") {
        out.health = "broken";
        filter({ key: "health", value: "broken", label: "Broken links" }, rawText);
      } else if (v === "unopened" || v === "unvisited" || v === "new") {
        out.neverOpened = true;
        filter({ key: "visits", value: "0", label: "Never opened" }, rawText);
      }
    }
  }
  while ((m = q.match(/\s#([\w-]{2,})/))) {
    out.tags.push(m[1]!.toLowerCase());
    filter({ key: "tag", value: m[1]!.toLowerCase(), label: `Tag: ${m[1]!.toLowerCase()}` }, m[0]);
    q = q.replace(m[0], " ");
  }

  const addDate = (after: Date | undefined, before: Date | undefined, label: string, value: string, rawText: string) => {
    out.createdAfter = after;
    out.createdBefore = before;
    filter({ key: "date", value, label }, rawText);
  };
  const today = startOfDay(now);

  take(/\b(?:saved |added )?older than (a|an|one|two|three|four|five|six|ten|twelve|\d+) (day|week|month|year)s?\b/i, (mm) => {
    const n = NUM_WORDS[mm[1]!.toLowerCase()] ?? Number(mm[1]);
    const unit = mm[2]!.toLowerCase();
    addDate(undefined, new Date(now.getTime() - n * UNIT_DAYS[unit]! * DAY), `Older than ${n} ${unit}${n > 1 ? "s" : ""}`, `older:${n}${unit}`, mm[0]);
  }) ||
    take(/\b(?:saved |added )?(?:in the )?(?:last|past) (\d+|two|three|four|five|six|ten) (day|week|month|year)s\b/i, (mm) => {
      const n = NUM_WORDS[mm[1]!.toLowerCase()] ?? Number(mm[1]);
      const unit = mm[2]!.toLowerCase();
      addDate(new Date(now.getTime() - n * UNIT_DAYS[unit]! * DAY), undefined, `Saved in the last ${n} ${unit}s`, `last:${n}${unit}`, mm[0]);
    }) ||
    take(/\b(?:saved |added )?today\b/i, (mm) => addDate(today, undefined, "Saved today", "today", mm[0])) ||
    take(/\b(?:saved |added )?yesterday\b/i, (mm) => addDate(new Date(today.getTime() - DAY), today, "Saved yesterday", "yesterday", mm[0])) ||
    take(/\b(?:saved |added )?this week\b/i, (mm) => addDate(new Date(now.getTime() - 7 * DAY), undefined, "Saved this week", "this_week", mm[0])) ||
    take(/\b(?:saved |added )?last week\b/i, (mm) =>
      addDate(new Date(now.getTime() - 14 * DAY), new Date(now.getTime() - 7 * DAY), "Saved last week", "last_week", mm[0]),
    ) ||
    take(/\b(?:saved |added )?this month\b/i, (mm) =>
      addDate(new Date(now.getFullYear(), now.getMonth(), 1), undefined, "Saved this month", "this_month", mm[0]),
    ) ||
    take(/\b(?:saved |added )?last month\b/i, (mm) =>
      addDate(new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 1), "Saved last month", "last_month", mm[0]),
    ) ||
    take(/\b(?:saved |added )?this year\b/i, (mm) => addDate(new Date(now.getFullYear(), 0, 1), undefined, "Saved this year", "this_year", mm[0])) ||
    take(/\b(?:saved |added )?last year\b/i, (mm) =>
      addDate(new Date(now.getFullYear() - 1, 0, 1), new Date(now.getFullYear(), 0, 1), "Saved last year", "last_year", mm[0]),
    ) ||
    take(/\b(?:saved |added |from |in )(\d{4})\b/i, (mm) => {
      out.year = Number(mm[1]);
      filter({ key: "year", value: mm[1]!, label: `Saved in ${mm[1]}` }, mm[0]);
    });

  const sortBy = (value: NonNullable<ParsedQuery["sort"]>, label: string) => (mm: RegExpMatchArray) => {
    out.sort = value;
    filter({ key: "sort", value, label }, mm[0]);
  };
  take(/\b(most visited|most used|most opened|popular|frequently (?:used|visited))\b/i, sortBy("visits", "Most visited")) ||
    take(/\b(least visited|rarely (?:used|visited))\b/i, sortBy("least_visits", "Least visited")) ||
    take(/\b(recently (?:visited|opened|used)|last opened)\b/i, sortBy("recent_visit", "Recently visited")) ||
    take(/\b(newest|latest|recently (?:added|saved))\b/i, sortBy("newest", "Newest first")) ||
    take(/\b(oldest)\b/i, sortBy("oldest", "Oldest first"));

  take(/\b(never (?:opened|visited|used)|unopened|unvisited)\b/i, (mm) => {
    out.neverOpened = true;
    filter({ key: "visits", value: "0", label: "Never opened" }, mm[0]);
  });
  take(/\b(broken|dead) links?\b|\bbroken\b/i, (mm) => {
    out.health = "broken";
    filter({ key: "health", value: "broken", label: "Broken links" }, mm[0]);
  });
  take(/\bpinned\b/i, (mm) => {
    out.pinned = true;
    filter({ key: "pinned", value: "true", label: "Pinned" }, mm[0]);
  });

  parseTerms(q.replace(/\bshow me\b/gi, " "), out);
  return out;
}

/** Turn the leftover text into AND-of-OR clauses plus exclusions. */
function parseTerms(rest: string, out: ParsedQuery): void {
  const tokenRe = /(-?)"([^"]*)"|(\S+)/g;
  type Tok = { term: Term; neg: boolean } | { op: "OR" | "AND" | "NOT" };
  const toks: Tok[] = [];
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(rest))) {
    if (m[2] !== undefined) {
      const v = m[2].trim().toLowerCase();
      if (v) toks.push({ term: { value: v, phrase: true }, neg: m[1] === "-" });
      continue;
    }
    const w = m[3]!;
    if (w === "OR" || w === "|" || w === "||") toks.push({ op: "OR" });
    else if (w === "AND" || w === "&&") toks.push({ op: "AND" });
    else if (w === "NOT") toks.push({ op: "NOT" });
    else if (w.length > 1 && w.startsWith("-")) toks.push({ term: { value: w.slice(1).toLowerCase(), phrase: false }, neg: true });
    else if (!FILLER.has(w.toLowerCase())) toks.push({ term: { value: w.toLowerCase(), phrase: false }, neg: false });
  }

  let pendingOr = false;
  let pendingNot = false;
  for (const t of toks) {
    if ("op" in t) {
      if (t.op === "OR") pendingOr = out.clauses.length > 0;
      else if (t.op === "NOT") pendingNot = true;
      continue;
    }
    if (t.neg || pendingNot) {
      out.exclude.push(t.term);
      out.removable.push({ label: `Allow “${t.term.value}”`, raw: t.term.phrase ? `-"${t.term.value}"` : `-${t.term.value}` });
      pendingNot = false;
      pendingOr = false;
      continue;
    }
    if (pendingOr) out.clauses[out.clauses.length - 1]!.push(t.term);
    else out.clauses.push([t.term]);
    pendingOr = false;
  }
  out.clauses = out.clauses.slice(0, 8);
  out.text = out.clauses
    .map((c) => c.map((t) => (t.phrase ? `"${t.value}"` : t.value)).join(" OR "))
    .join(" ")
    .trim();
}

// ---------------------------------------------------------------- text helpers

const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;
let segmenter: Intl.Segmenter | null = null;

export function fold(s: string | null | undefined): string {
  return (s ?? "").toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
}

/** Lower-cased, accent-folded words. Chinese/Japanese/Korean text is split with Intl.Segmenter. */
export function words(s: string | null | undefined): string[] {
  const t = fold(s);
  if (!t) return [];
  if (CJK.test(t) && typeof Intl !== "undefined" && "Segmenter" in Intl) {
    segmenter ??= new Intl.Segmenter("zh", { granularity: "word" });
    const out: string[] = [];
    for (const seg of segmenter.segment(t)) if (seg.isWordLike) out.push(seg.segment);
    return out;
  }
  return t.split(/[^\p{L}\p{N}+#]+/u).filter((w) => w.length > 0);
}

function damerau(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length]![b.length]!;
}

export function tokenScore(token: string, fieldWords: string[], fieldText: string): number {
  let best = 0;
  for (const w of fieldWords) {
    if (w === token) return 1;
    if (token.length >= 2 && w.startsWith(token)) best = Math.max(best, 0.85);
    else if (token.length >= 4) {
      const max = token.length >= 7 ? 2 : 1;
      if (damerau(token, w.slice(0, token.length + 1), max) <= max || damerau(token, w, max) <= max) best = Math.max(best, 0.5);
    }
  }
  if (best < 0.6 && token.length >= 3 && fieldText.includes(token)) best = Math.max(best, 0.6);
  return best;
}

// ---------------------------------------------------------------- passages

export interface Passage {
  text: string;
  charStart: number;
}

/** Split page text into ~600-character passages on sentence boundaries. */
export function splitPassages(text: string | null | undefined, target = 600, max = 12): Passage[] {
  const src = (text ?? "").trim();
  if (!src) return [];
  const out: Passage[] = [];
  const sentenceRe = /[^.!?。！？]+[.!?。！？]*\s*/g;
  let start = 0;
  let buf = "";
  let m: RegExpExecArray | null;
  while ((m = sentenceRe.exec(src)) && out.length < max) {
    if (!buf) start = m.index;
    buf += m[0];
    if (buf.length >= target) {
      out.push({ text: buf.trim(), charStart: start });
      buf = "";
    }
    if (m[0].length === 0) sentenceRe.lastIndex++;
  }
  if (buf.trim() && out.length < max) out.push({ text: buf.trim(), charStart: start });
  return out;
}

/** A ~240-character window of the passage around the first matching word. */
export function snippet(text: string, tokens: string[], size = 240): string {
  if (text.length <= size) return text;
  const lower = fold(text);
  let at = -1;
  for (const t of tokens) {
    const i = lower.indexOf(t);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  if (at < 0) return `${text.slice(0, size).trimEnd()}…`;
  const from = Math.max(0, at - Math.floor(size / 3));
  const to = Math.min(text.length, from + size);
  return `${from > 0 ? "…" : ""}${text.slice(from, to).trim()}${to < text.length ? "…" : ""}`;
}

/** Best keyword-matching passage of a dial's page text, or null. */
export function bestPassage(d: Dial, parsed: ParsedQuery): (Passage & { score: number }) | null {
  const tokens = positiveTokens(parsed);
  const phrases = parsed.clauses.flat().filter((t) => t.phrase).map((t) => t.value);
  if (!tokens.length && !phrases.length) return null;
  let best: (Passage & { score: number }) | null = null;
  for (const p of splitPassages(d.pageText)) {
    const folded = fold(p.text);
    const pw = words(p.text);
    let score = 0;
    for (const t of tokens) score += tokenScore(t, pw, folded);
    for (const ph of phrases) if (folded.includes(ph)) score += 1.5;
    if (score > 0 && (!best || score > best.score)) best = { ...p, score };
  }
  return best ? { ...best, text: snippet(best.text, [...phrases, ...tokens]) } : null;
}

export function positiveTokens(parsed: ParsedQuery): string[] {
  return [...new Set(parsed.clauses.flat().filter((t) => !t.phrase).flatMap((t) => words(t.value)))];
}

// ---------------------------------------------------------------- language detection

const STOPWORDS: Record<string, string[]> = {
  en: ["the", "and", "of", "to", "is", "in", "that", "for", "with", "you", "this", "are"],
  es: ["el", "la", "de", "que", "y", "en", "los", "por", "las", "para", "una", "con"],
  fr: ["le", "la", "les", "de", "et", "des", "est", "que", "une", "pour", "dans", "pas"],
  de: ["der", "die", "und", "das", "ist", "nicht", "mit", "den", "ein", "zu", "auf", "sie"],
  pt: ["o", "que", "de", "não", "uma", "para", "com", "os", "do", "da", "em", "você"],
  it: ["il", "che", "di", "non", "per", "una", "sono", "della", "gli", "con", "anche", "questo"],
  nl: ["de", "het", "een", "en", "van", "is", "niet", "op", "dat", "zijn", "voor", "met"],
};

/** Rough page language from script, then common words. Returns ISO 639-1 or null. */
export function detectLang(text: string | null | undefined): string | null {
  const s = (text ?? "").slice(0, 3000);
  if (s.trim().length < 20) return null;
  const count = (re: RegExp) => (s.match(re) ?? []).length;
  const letters = Math.max(1, count(/\p{L}/gu));
  const scripts: Array<[string, RegExp]> = [
    ["ja", /[\u3040-\u30ff]/g],
    ["ko", /[\uac00-\ud7af]/g],
    ["zh", /[\u4e00-\u9fff]/g],
    ["ru", /[\u0400-\u04ff]/g],
    ["ar", /[\u0600-\u06ff]/g],
    ["he", /[\u0590-\u05ff]/g],
    ["el", /[\u0370-\u03ff]/g],
    ["th", /[\u0e00-\u0e7f]/g],
    ["hi", /[\u0900-\u097f]/g],
  ];
  for (const [lang, re] of scripts) {
    const n = count(re);
    if (lang === "ja" && n / letters > 0.05) return "ja";
    if (n / letters > 0.3) return lang;
  }
  const ws = s.toLowerCase().split(/[^\p{L}]+/u);
  let best: string | null = null;
  let bestN = 0;
  for (const [lang, list] of Object.entries(STOPWORDS)) {
    const set = new Set(list);
    const n = ws.reduce((a, w) => a + (set.has(w) ? 1 : 0), 0);
    if (n > bestN) {
      best = lang;
      bestN = n;
    }
  }
  return bestN >= 3 ? best : null;
}

// ---------------------------------------------------------------- ranking

export interface ScoredDial {
  dial: Dial;
  score: number;
  matchedOn: string[];
}

const FIELDS: Array<{ name: string; weight: number; get: (d: Dial) => string }> = [
  { name: "title", weight: 3, get: (d) => d.title },
  { name: "domain", weight: 2.2, get: (d) => d.domain },
  { name: "tags", weight: 2, get: (d) => d.tags.join(" ") },
  { name: "category", weight: 1.2, get: (d) => `${d.category ?? ""} ${d.contentType ?? ""}` },
  { name: "notes", weight: 1.8, get: (d) => d.notes ?? "" },
  { name: "description", weight: 1, get: (d) => d.description ?? "" },
  { name: "url", weight: 1, get: (d) => d.url.replace(/^https?:\/\//, "") },
  { name: "content", weight: 0.5, get: (d) => (d.pageText ?? "").slice(0, 4000) },
];

type FieldIndex = Array<{ name: string; weight: number; text: string; words: string[] }>;

function indexDial(d: Dial): FieldIndex {
  return FIELDS.map((f) => {
    const text = fold(f.get(d));
    return { name: f.name, weight: f.weight, text, words: words(text) };
  });
}

/** Structured filters that don't need text scoring (the API applies most of these in SQL too). */
export function applyFilters(dials: Dial[], parsed: ParsedQuery, groupIdsForName: number[] | null): Dial[] {
  let pool = dials;
  if (parsed.createdAfter) pool = pool.filter((d) => d.createdAt >= parsed.createdAfter!);
  if (parsed.createdBefore) pool = pool.filter((d) => d.createdAt < parsed.createdBefore!);
  if (parsed.year) pool = pool.filter((d) => d.createdAt.getFullYear() === parsed.year);
  if (parsed.site) pool = pool.filter((d) => d.domain === parsed.site || d.domain.endsWith(`.${parsed.site}`) || d.domain.includes(parsed.site!));
  for (const s of parsed.excludeSites) pool = pool.filter((d) => !(d.domain === s || d.domain.endsWith(`.${s}`)));
  if (groupIdsForName) pool = pool.filter((d) => d.groupId !== null && groupIdsForName.includes(d.groupId));
  for (const t of parsed.tags) pool = pool.filter((d) => d.tags.some((x) => x === t || x.startsWith(t)));
  for (const t of parsed.excludeTags) pool = pool.filter((d) => !d.tags.includes(t));
  if (parsed.contentType) pool = pool.filter((d) => (d.contentType ?? "").toLowerCase() === parsed.contentType!.toLowerCase());
  if (parsed.category) pool = pool.filter((d) => (d.category ?? "").toLowerCase().includes(parsed.category!.toLowerCase()));
  if (parsed.neverOpened) pool = pool.filter((d) => d.visitCount === 0);
  if (parsed.health) pool = pool.filter((d) => d.healthStatus === parsed.health);
  if (parsed.pinned) pool = pool.filter((d) => d.pinned);
  if (parsed.lang) pool = pool.filter((d) => d.lang === parsed.lang);
  for (const h of parsed.has) {
    if (h === "note") pool = pool.filter((d) => !!d.notes?.trim());
    else if (h === "tag") pool = pool.filter((d) => d.tags.length > 0);
    else if (h === "description") pool = pool.filter((d) => !!d.description?.trim());
    else if (h === "content") pool = pool.filter((d) => !!d.pageText?.trim());
  }
  return pool;
}

function termScore(term: Term, idx: FieldIndex): { score: number; field: string } {
  if (term.phrase) {
    let best = 0;
    let field = "";
    for (const f of idx) if (f.weight * 1.1 > best && f.text.includes(term.value)) { best = f.weight * 1.1; field = f.name; }
    return { score: best, field };
  }
  // A token like "node.js" becomes several words; all of them must match.
  const subs = words(term.value);
  if (!subs.length) return { score: 0, field: "" };
  let total = 0;
  let field = "";
  for (const tok of subs) {
    let best = 0;
    for (const f of idx) {
      const s = tokenScore(tok, f.words, f.text) * f.weight;
      if (s > best) { best = s; field = f.name; }
    }
    if (best === 0) return { score: 0, field: "" };
    total += best;
  }
  return { score: total / subs.length, field };
}

function excluded(parsed: ParsedQuery, idx: FieldIndex): boolean {
  for (const t of parsed.exclude) {
    if (t.phrase) {
      if (idx.some((f) => f.text.includes(t.value))) return true;
    } else {
      const subs = words(t.value);
      if (subs.length && subs.every((s) => idx.some((f) => f.words.includes(s)))) return true;
    }
  }
  return false;
}

/** Plain single-word clauses are scored per word (as before); OR clauses take their best term. */
function scoringClauses(parsed: ParsedQuery): Term[][] {
  const out: Term[][] = [];
  for (const c of parsed.clauses) {
    if (c.length === 1 && !c[0]!.phrase) for (const w of words(c[0]!.value)) out.push([{ value: w, phrase: false }]);
    else out.push(c);
  }
  return out.slice(0, 8);
}

export function boost(d: Dial, now: Date): number {
  const ageDays = (now.getTime() - (d.lastVisitedAt ?? d.createdAt).getTime()) / DAY;
  return Math.log1p(d.visitCount) * 0.35 + (d.pinned ? 0.4 : 0) + Math.max(0, 0.3 - ageDays / 365);
}

export function sortResults(scored: ScoredDial[], sort: ParsedQuery["sort"]): ScoredDial[] {
  const by: Record<string, (a: ScoredDial, b: ScoredDial) => number> = {
    visits: (a, b) => b.dial.visitCount - a.dial.visitCount || b.score - a.score,
    least_visits: (a, b) => a.dial.visitCount - b.dial.visitCount || b.score - a.score,
    recent_visit: (a, b) => (b.dial.lastVisitedAt?.getTime() ?? 0) - (a.dial.lastVisitedAt?.getTime() ?? 0),
    newest: (a, b) => b.dial.createdAt.getTime() - a.dial.createdAt.getTime(),
    oldest: (a, b) => a.dial.createdAt.getTime() - b.dial.createdAt.getTime(),
  };
  return scored.sort(sort ? by[sort]! : (a, b) => b.score - a.score);
}

export function rankDials(dials: Dial[], parsed: ParsedQuery, groupIdsForName: number[] | null, now = new Date()): ScoredDial[] {
  const pool = applyFilters(dials, parsed, groupIdsForName);
  const clauses = scoringClauses(parsed);
  const hasExclusions = parsed.exclude.length > 0;
  const indexes = new Map<number, FieldIndex>();
  const idxOf = (d: Dial) => {
    let i = indexes.get(d.id);
    if (!i) { i = indexDial(d); indexes.set(d.id, i); }
    return i;
  };

  const scoreOne = (d: Dial, requireAll: boolean): ScoredDial | null => {
    if (!clauses.length && !hasExclusions) return { dial: d, score: Math.round(boost(d, now) * 100) / 100, matchedOn: [] };
    const idx = idxOf(d);
    if (hasExclusions && excluded(parsed, idx)) return null;
    let total = 0;
    const matched = new Set<string>();
    for (const clause of clauses) {
      let best = 0;
      let bestField = "";
      for (const t of clause) {
        const r = termScore(t, idx);
        if (r.score > best) { best = r.score; bestField = r.field; }
      }
      if (best === 0 && requireAll) return null;
      if (best > 0) matched.add(bestField);
      total += best;
    }
    if (clauses.length && total === 0) return null;
    total += boost(d, now);
    return { dial: d, score: Math.round(total * 100) / 100, matchedOn: [...matched] };
  };

  let scored = pool.map((d) => scoreOne(d, true)).filter((x): x is ScoredDial => !!x);
  // Nothing matched every word: fall back to any word (phrases are still required as written).
  if (!scored.length && clauses.length > 1) scored = pool.map((d) => scoreOne(d, false)).filter((x): x is ScoredDial => !!x);
  return sortResults(scored, parsed.sort);
}

// ---------------------------------------------------------------- widening

/** Looser versions of the query to offer when it found little or nothing. */
export function widenOptions(raw: string, parsed: ParsedQuery): Array<{ label: string; query: string }> {
  const out: Array<{ label: string; query: string }> = [];
  const seen = new Set<string>([normalizeQuery(raw)]);
  const add = (label: string, query: string) => {
    const q = query.replace(/\s+/g, " ").trim();
    if (!q || seen.has(normalizeQuery(q))) return;
    seen.add(normalizeQuery(q));
    out.push({ label, query: q });
  };
  for (const r of parsed.removable) {
    if (r.raw && raw.includes(r.raw)) add(r.label.startsWith("Allow") ? r.label : `Without “${r.label}”`, raw.replace(r.raw, " "));
  }
  if (raw.includes('"')) add("Match words in any order", raw.replace(/"/g, " "));
  const plain = parsed.clauses.flat().map((t) => t.value);
  if (parsed.clauses.length > 1 && parsed.filters.length === 0) add("Match any of the words", plain.join(" OR "));
  if (parsed.filters.length > 1 && plain.length) add("Only the words", plain.join(" "));
  return out.slice(0, 4);
}

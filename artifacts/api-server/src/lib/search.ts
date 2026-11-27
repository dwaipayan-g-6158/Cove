import type { Dial } from "@workspace/db";

// Spotlight search: natural-language phrases and key:value filters are pulled
// out of the query, the rest is matched with typo tolerance across fields.

export interface SearchFilter {
  key: string;
  value: string;
  label: string;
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
}

const DAY = 86_400_000;
const NUM_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, twelve: 12 };
const UNIT_DAYS: Record<string, number> = { day: 1, week: 7, month: 30, year: 365 };

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function parseQuery(raw: string, now = new Date()): ParsedQuery {
  let q = ` ${raw.trim()} `;
  const out: ParsedQuery = { text: "", filters: [], tags: [] };
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const m = q.match(re);
    if (m) {
      fn(m);
      q = q.replace(m[0], " ");
      return true;
    }
    return false;
  };

  // key:value filters (value may be quoted)
  const kv = /\s(group|site|domain|tag|year|type|category|cat|in):(?:"([^"]+)"|(\S+))/i;
  let m: RegExpMatchArray | null;
  while ((m = q.match(kv))) {
    const key = m[1]!.toLowerCase();
    const value = (m[2] ?? m[3] ?? "").trim();
    q = q.replace(m[0], " ");
    if (!value) continue;
    if (key === "group" || key === "in") {
      out.group = value;
      out.filters.push({ key: "group", value, label: `Group: ${value}` });
    } else if (key === "site" || key === "domain") {
      out.site = value.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "");
      out.filters.push({ key: "site", value: out.site, label: `Site: ${out.site}` });
    } else if (key === "tag") {
      out.tags.push(value.toLowerCase());
      out.filters.push({ key: "tag", value: value.toLowerCase(), label: `Tag: ${value.toLowerCase()}` });
    } else if (key === "year" && /^\d{4}$/.test(value)) {
      out.year = Number(value);
      out.filters.push({ key: "year", value, label: `Saved in ${value}` });
    } else if (key === "type") {
      out.contentType = value;
      out.filters.push({ key: "type", value, label: `Type: ${value}` });
    } else if (key === "category" || key === "cat") {
      out.category = value;
      out.filters.push({ key: "category", value, label: `Category: ${value}` });
    }
  }
  while ((m = q.match(/\s#([\w-]{2,})/))) {
    out.tags.push(m[1]!.toLowerCase());
    out.filters.push({ key: "tag", value: m[1]!.toLowerCase(), label: `Tag: ${m[1]!.toLowerCase()}` });
    q = q.replace(m[0], " ");
  }

  const addDate = (after: Date | undefined, before: Date | undefined, label: string, value: string) => {
    out.createdAfter = after;
    out.createdBefore = before;
    out.filters.push({ key: "date", value, label });
  };
  const today = startOfDay(now);

  take(/\b(?:saved |added )?older than (a|an|one|two|three|four|five|six|ten|twelve|\d+) (day|week|month|year)s?\b/i, (mm) => {
    const n = NUM_WORDS[mm[1]!.toLowerCase()] ?? Number(mm[1]);
    const unit = mm[2]!.toLowerCase();
    addDate(undefined, new Date(now.getTime() - n * UNIT_DAYS[unit]! * DAY), `Older than ${n} ${unit}${n > 1 ? "s" : ""}`, `older:${n}${unit}`);
  }) ||
    take(/\b(?:saved |added )?(?:in the )?(?:last|past) (\d+|two|three|four|five|six|ten) (day|week|month|year)s\b/i, (mm) => {
      const n = NUM_WORDS[mm[1]!.toLowerCase()] ?? Number(mm[1]);
      const unit = mm[2]!.toLowerCase();
      addDate(new Date(now.getTime() - n * UNIT_DAYS[unit]! * DAY), undefined, `Saved in the last ${n} ${unit}s`, `last:${n}${unit}`);
    }) ||
    take(/\b(?:saved |added )?today\b/i, () => addDate(today, undefined, "Saved today", "today")) ||
    take(/\b(?:saved |added )?yesterday\b/i, () => addDate(new Date(today.getTime() - DAY), today, "Saved yesterday", "yesterday")) ||
    take(/\b(?:saved |added )?this week\b/i, () => addDate(new Date(now.getTime() - 7 * DAY), undefined, "Saved this week", "this_week")) ||
    take(/\b(?:saved |added )?last week\b/i, () =>
      addDate(new Date(now.getTime() - 14 * DAY), new Date(now.getTime() - 7 * DAY), "Saved last week", "last_week"),
    ) ||
    take(/\b(?:saved |added )?this month\b/i, () =>
      addDate(new Date(now.getFullYear(), now.getMonth(), 1), undefined, "Saved this month", "this_month"),
    ) ||
    take(/\b(?:saved |added )?last month\b/i, () =>
      addDate(new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 1), "Saved last month", "last_month"),
    ) ||
    take(/\b(?:saved |added )?this year\b/i, () => addDate(new Date(now.getFullYear(), 0, 1), undefined, "Saved this year", "this_year")) ||
    take(/\b(?:saved |added )?last year\b/i, () =>
      addDate(new Date(now.getFullYear() - 1, 0, 1), new Date(now.getFullYear(), 0, 1), "Saved last year", "last_year"),
    ) ||
    take(/\b(?:saved |added |from |in )(\d{4})\b/i, (mm) => {
      out.year = Number(mm[1]);
      out.filters.push({ key: "year", value: mm[1]!, label: `Saved in ${mm[1]}` });
    });

  take(/\b(most visited|most used|most opened|popular|frequently (?:used|visited))\b/i, () => {
    out.sort = "visits";
    out.filters.push({ key: "sort", value: "visits", label: "Most visited" });
  }) ||
    take(/\b(least visited|rarely (?:used|visited))\b/i, () => {
      out.sort = "least_visits";
      out.filters.push({ key: "sort", value: "least_visits", label: "Least visited" });
    }) ||
    take(/\b(recently (?:visited|opened|used)|last opened)\b/i, () => {
      out.sort = "recent_visit";
      out.filters.push({ key: "sort", value: "recent_visit", label: "Recently visited" });
    }) ||
    take(/\b(newest|latest|recently (?:added|saved))\b/i, () => {
      out.sort = "newest";
      out.filters.push({ key: "sort", value: "newest", label: "Newest first" });
    }) ||
    take(/\b(oldest)\b/i, () => {
      out.sort = "oldest";
      out.filters.push({ key: "sort", value: "oldest", label: "Oldest first" });
    });

  take(/\b(never (?:opened|visited|used)|unopened|unvisited)\b/i, () => {
    out.neverOpened = true;
    out.filters.push({ key: "visits", value: "0", label: "Never opened" });
  });
  take(/\b(broken|dead) links?\b|\bbroken\b/i, () => {
    out.health = "broken";
    out.filters.push({ key: "health", value: "broken", label: "Broken links" });
  });
  take(/\bpinned\b/i, () => {
    out.pinned = true;
    out.filters.push({ key: "pinned", value: "true", label: "Pinned" });
  });

  out.text = q
    .replace(/\b(saved|added|links?|bookmarks?|show me|find|my)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return out;
}

// ---------------------------------------------------------------- fuzzy matching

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

function words(s: string | null | undefined): string[] {
  return (s ?? "")
    .toLowerCase()
    .split(/[^a-z0-9+#]+/i)
    .filter((w) => w.length > 0);
}

function tokenScore(token: string, fieldWords: string[], fieldText: string): number {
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
  { name: "content", weight: 0.5, get: (d) => (d.pageText ?? "").slice(0, 1500) },
];

export function rankDials(dials: Dial[], parsed: ParsedQuery, groupIdsForName: number[] | null, now = new Date()): ScoredDial[] {
  let pool = dials;
  if (parsed.createdAfter) pool = pool.filter((d) => d.createdAt >= parsed.createdAfter!);
  if (parsed.createdBefore) pool = pool.filter((d) => d.createdAt < parsed.createdBefore!);
  if (parsed.year) pool = pool.filter((d) => d.createdAt.getFullYear() === parsed.year);
  if (parsed.site) pool = pool.filter((d) => d.domain === parsed.site || d.domain.endsWith(`.${parsed.site}`) || d.domain.includes(parsed.site!));
  if (groupIdsForName) pool = pool.filter((d) => d.groupId !== null && groupIdsForName.includes(d.groupId));
  for (const t of parsed.tags) pool = pool.filter((d) => d.tags.some((x) => x === t || x.startsWith(t)));
  if (parsed.contentType) pool = pool.filter((d) => (d.contentType ?? "").toLowerCase() === parsed.contentType!.toLowerCase());
  if (parsed.category) pool = pool.filter((d) => (d.category ?? "").toLowerCase().includes(parsed.category!.toLowerCase()));
  if (parsed.neverOpened) pool = pool.filter((d) => d.visitCount === 0);
  if (parsed.health) pool = pool.filter((d) => d.healthStatus === parsed.health);
  if (parsed.pinned) pool = pool.filter((d) => d.pinned);

  const tokens = words(parsed.text).slice(0, 8);
  const scoreOne = (d: Dial, requireAll: boolean): ScoredDial | null => {
    let total = 0;
    const matched = new Set<string>();
    for (const tok of tokens) {
      let best = 0;
      let bestField = "";
      for (const f of FIELDS) {
        const text = f.get(d).toLowerCase();
        const s = tokenScore(tok, words(text), text) * f.weight;
        if (s > best) {
          best = s;
          bestField = f.name;
        }
      }
      if (best === 0 && requireAll) return null;
      if (best > 0) matched.add(bestField);
      total += best;
    }
    if (tokens.length && total === 0) return null;
    const ageDays = (now.getTime() - (d.lastVisitedAt ?? d.createdAt).getTime()) / DAY;
    total += Math.log1p(d.visitCount) * 0.35 + (d.pinned ? 0.4 : 0) + Math.max(0, 0.3 - ageDays / 365);
    return { dial: d, score: Math.round(total * 100) / 100, matchedOn: [...matched] };
  };

  let scored = pool.map((d) => scoreOne(d, true)).filter((x): x is ScoredDial => !!x);
  if (!scored.length && tokens.length > 1) scored = pool.map((d) => scoreOne(d, false)).filter((x): x is ScoredDial => !!x);

  const by: Record<string, (a: ScoredDial, b: ScoredDial) => number> = {
    visits: (a, b) => b.dial.visitCount - a.dial.visitCount || b.score - a.score,
    least_visits: (a, b) => a.dial.visitCount - b.dial.visitCount || b.score - a.score,
    recent_visit: (a, b) => (b.dial.lastVisitedAt?.getTime() ?? 0) - (a.dial.lastVisitedAt?.getTime() ?? 0),
    newest: (a, b) => b.dial.createdAt.getTime() - a.dial.createdAt.getTime(),
    oldest: (a, b) => a.dial.createdAt.getTime() - b.dial.createdAt.getTime(),
  };
  scored.sort(parsed.sort ? by[parsed.sort]! : (a, b) => b.score - a.score);
  return scored;
}

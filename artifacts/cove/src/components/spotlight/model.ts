// Pure Spotlight helpers (no React or DOM) so they can be unit tested with node:test.
import { highlightRanges, words } from "@workspace/search-core";

// ---------------------------------------------------------------- why a result matched

export type MatchReason = { key: string; label: string; tip: string; icon: string };

const REASONS: Record<string, Omit<MatchReason, "key">> = {
  title: { label: "Title", tip: "Found in the title", icon: "lucide:heading" },
  domain: { label: "Site", tip: "Found in the site name", icon: "lucide:globe" },
  tags: { label: "Tags", tip: "Found in the tags", icon: "lucide:hash" },
  category: { label: "Type", tip: "Matches the kind of page", icon: "lucide:shapes" },
  notes: { label: "Your note", tip: "Found in your note", icon: "lucide:sticky-note" },
  description: { label: "Description", tip: "Found in the description", icon: "lucide:align-left" },
  url: { label: "Link", tip: "Found in the link", icon: "lucide:link" },
  content: { label: "Page text", tip: "Found in the page text", icon: "lucide:file-text" },
  meaning: { label: "Similar meaning", tip: "Similar in meaning", icon: "lucide:sparkles" },
};

/** Plain-language reasons for a result, in the server's order, without duplicates. */
export function matchReasons(matchedOn?: readonly string[] | null): MatchReason[] {
  const out: MatchReason[] = [];
  for (const k of matchedOn ?? []) {
    const r = REASONS[k];
    if (r && !out.some((x) => x.key === k)) out.push({ key: k, ...r });
  }
  return out;
}

/** The reason worth a small icon on the row. A title match is obvious from the highlight. */
export function rowReason(matchedOn?: readonly string[] | null): MatchReason | null {
  if (matchedOn?.includes("title")) return null;
  return matchReasons(matchedOn)[0] ?? null;
}

// ---------------------------------------------------------------- query modes

/** "> theme" → "theme" (command mode); null when the query isn't a command query. */
export function commandText(q: string): string | null {
  const t = q.trimStart();
  return t.startsWith(">") ? t.slice(1).trim() : null;
}

/** "#design @Work react" → "tag:design group:Work react". Other text is unchanged. */
export function toServerQuery(q: string): string {
  return q.replace(/(^|\s)#([^\s#]+)/g, "$1tag:$2").replace(/(^|\s)@([^\s@]+)/g, "$1group:$2");
}

const FILTER_PREFIX = /^-?(site|domain|group|in|tag|year|type|has|is|lang|category|cat):/i;

/** A bare web address the user may want to save ("github.com/x", "https://…"). */
export function looksLikeUrl(s: string): boolean {
  const t = s.trim();
  if (!t || /\s/.test(t) || FILTER_PREFIX.test(t)) return false;
  if (/^https?:\/\/[^\s/]+\.\S+$/i.test(t) || /^https?:\/\/localhost(:\d+)?(\/\S*)?$/i.test(t)) return true;
  return /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(t);
}

export function normalizeUrl(s: string): string {
  const t = s.trim();
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

/** "https://www.example.com/a/" → "example.com/a" */
export function prettyUrl(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
}

// ---------------------------------------------------------------- filter autocomplete

export type FilterKey = "site" | "group" | "tag" | "year" | "type" | "has" | "is";
export type FilterSource = Partial<Record<FilterKey, readonly string[]>>;
export type Suggestion = { id: string; label: string; detail: string; icon: string; query: string };

const KEY_ALIAS: Record<string, FilterKey> = {
  site: "site", domain: "site", group: "group", in: "group", tag: "tag", year: "year", type: "type", has: "has", is: "is",
};
const FIXED_VALUES: Partial<Record<FilterKey, string[]>> = {
  has: ["note", "tags", "description", "content"],
  is: ["pinned", "broken", "unopened"],
};
const KEY_META: Record<FilterKey, { detail: string; icon: string }> = {
  site: { detail: "Website", icon: "lucide:globe" },
  group: { detail: "Group", icon: "lucide:folder" },
  tag: { detail: "Tag", icon: "lucide:hash" },
  year: { detail: "Saved in", icon: "lucide:calendar" },
  type: { detail: "Kind of page", icon: "lucide:shapes" },
  has: { detail: "Has", icon: "lucide:check-check" },
  is: { detail: "Status", icon: "lucide:filter" },
};

const TOKEN = /(^|\s)(?:(-?)(site|domain|group|in|tag|year|type|has|is):"?([^\s"]*)|([#@])([^\s#@]*))$/i;

/** The filter being typed at the end of the query ("react site:gi" → site, "gi"), if any. */
export function typingFilter(q: string): { key: FilterKey; partial: string; start: number; prefix: string } | null {
  const m = TOKEN.exec(q);
  if (!m) return null;
  const start = m.index + (m[1]?.length ?? 0);
  if (m[5]) return { key: m[5] === "#" ? "tag" : "group", partial: m[6] ?? "", start, prefix: m[5] };
  const raw = (m[3] ?? "").toLowerCase();
  const key = KEY_ALIAS[raw];
  if (!key) return null;
  return { key, partial: m[4] ?? "", start, prefix: `${m[2] ?? ""}${raw}:` };
}

/** Completions for the filter at the end of the query. Each one carries the full new query. */
export function filterSuggestions(q: string, src: FilterSource, limit = 6): Suggestion[] {
  const t = typingFilter(q);
  if (!t) return [];
  const p = t.partial.toLowerCase();
  const values = [...(src[t.key] ?? []), ...(FIXED_VALUES[t.key] ?? [])];
  // Already complete: let Enter run the search instead of completing something longer.
  if (p && values.some((v) => v.toLowerCase() === p)) return [];
  const starts: string[] = [];
  const contains: string[] = [];
  const seen = new Set<string>();
  for (const v of values) {
    const lv = v.toLowerCase();
    if (!v || seen.has(lv)) continue;
    seen.add(lv);
    if (lv.startsWith(p)) starts.push(v);
    else if (p.length >= 2 && lv.includes(p)) contains.push(v);
  }
  const head = q.slice(0, t.start);
  const symbol = t.prefix === "#" || t.prefix === "@";
  const meta = KEY_META[t.key];
  return [...starts, ...contains].slice(0, limit).map((v) => {
    const spaced = /\s/.test(v);
    const label = symbol && !spaced
      ? `${t.prefix}${v}`
      : `${symbol ? `${t.key}:` : t.prefix}${spaced ? `"${v}"` : v}`;
    return { id: `${t.key}:${v.toLowerCase()}`, label, detail: meta.detail, icon: meta.icon, query: `${head}${label} ` };
  });
}

// ---------------------------------------------------------------- removing a filter chip

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const RAW_KEYS: Record<string, string> = {
  site: "site|domain", "-site": "site|domain", group: "group|in", tag: "tag", "-tag": "tag", year: "year", type: "type",
  category: "category|cat", has: "has", lang: "lang", pinned: "is", health: "is", visits: "is",
};
const RAW_VALUES: Record<string, string> = { pinned: "pinned", health: "broken|dead", visits: "unopened|unvisited|new" };

/**
 * The query without one of the filters the server read from it, or null when the filter
 * can't be found in the text (e.g. a natural-language phrase the server has no widen option for).
 */
export function withoutFilter(
  q: string,
  f: { key: string; value: string; label: string },
  widen: readonly { label: string; query: string }[] = [],
): string | null {
  const w = widen.find((x) => x.label === `Without “${f.label}”`);
  if (w) return w.query;
  const keys = RAW_KEYS[f.key];
  if (!keys) return null;
  const neg = f.key.startsWith("-") ? "-" : "";
  const v = RAW_VALUES[f.key] ?? esc(f.value);
  const tries = [
    new RegExp(`(^|\\s)${neg}(?:${keys}):(?:"(?:${v})"|(?:${v}))(?=\\s|$)`, "i"),
    ...(f.key === "tag" ? [new RegExp(`(^|\\s)#${v}(?=\\s|$)`, "i")] : []),
    ...(f.key === "group" ? [new RegExp(`(^|\\s)@${v}(?=\\s|$)`, "i")] : []),
    new RegExp(`(^|\\s)${neg}(?:${keys}):(?:"[^"]*"|\\S+)`, "i"),
  ];
  for (const re of tries) {
    if (re.test(q)) return q.replace(re, " ").replace(/\s+/g, " ").trim();
  }
  return null;
}

// ---------------------------------------------------------------- text

/** Splits text into plain and highlighted parts for the search words. */
export function highlightParts(text: string, terms: string): { text: string; hit: boolean }[] {
  const list = terms
    .toLowerCase()
    .replace(/"|\bor\b/g, " ")
    .split(/\s+/)
    .filter((t) => t && !t.startsWith("-") && !t.includes(":"));
  if (!text) return [];
  // Word starts, initials ("gd" → Google Drive) and pieces inside words; one letter counts for the last word.
  const ranges = highlightRanges(text, words(list.join(" ")));
  if (!ranges.length) return [{ text, hit: false }];
  const out: { text: string; hit: boolean }[] = [];
  let at = 0;
  for (const r of ranges) {
    if (r.start < at) continue;
    if (r.start > at) out.push({ text: text.slice(at, r.start), hit: false });
    out.push({ text: text.slice(r.start, r.end), hit: true });
    at = r.end;
  }
  if (at < text.length) out.push({ text: text.slice(at), hit: false });
  return out;
}

/** A short, browser-safe text fragment (first few words of the passage, without ellipses). */
export function textFragment(text: string): string {
  const words = text.replace(/…/g, " ").trim().split(/\s+/).filter(Boolean);
  const start = words.length > 8 ? 1 : 0; // the first word of a snippet may be cut in half
  const phrase = words.slice(start, start + 6).join(" ");
  return phrase ? encodeURIComponent(phrase).replace(/-/g, "%2D") : "";
}

// ---------------------------------------------------------------- copy

export const TRY_EXAMPLES: { query: string; label: string }[] = [
  { query: "saved this week", label: "Links saved this week" },
  { query: "site:github.com", label: "Links from one website" },
  { query: "#", label: "Links with a tag" },
  { query: ">", label: "Commands: themes, workspaces, pages" },
];

export const PLACEHOLDERS = [
  "Search your links…",
  "Try “saved this week”",
  "Try site:github.com",
  "Type # for tags, @ for groups",
  "Type > for commands",
];

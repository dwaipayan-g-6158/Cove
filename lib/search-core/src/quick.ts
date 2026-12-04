// Word-level scoring shared by the API server (deep search) and the web app (instant search).
// Everything here is pure and allocation-light so it can run on every keystroke over tens of
// thousands of links.
import { damerau, fold, words } from "./tokenize";

/** How much a match in each field is worth. Shared so both tiers rank the same way. */
export const FIELD_WEIGHTS = {
  title: 3,
  domain: 2.2,
  tags: 2,
  group: 1.6,
  notes: 1.8,
  category: 1.2,
  description: 1,
  url: 1,
  content: 0.5,
} as const;
export type FieldName = keyof typeof FIELD_WEIGHTS;

export interface PreparedField {
  name: string;
  weight: number;
  /** Folded text. */
  text: string;
  words: string[];
  /** First letter of every word ("google drive" → "gd"). */
  initials: string;
}

export function makeField(name: string, weight: number, raw: string | null | undefined, withInitials = true): PreparedField {
  const text = fold(raw);
  const w = words(text);
  return { name, weight, text, words: w, initials: withInitials ? w.map((x) => x[0]).join("") : "" };
}

/** True when the letters of `token` appear in `word` in order, starting with its first letter. */
function isSubsequence(token: string, word: string): boolean {
  if (word[0] !== token[0] || word.length < token.length) return false;
  let i = 0;
  for (let j = 0; j < word.length && i < token.length; j++) if (word[j] === token[i]) i++;
  return i === token.length;
}

export const SCORE = { exact: 1, prefix: 0.85, prefixOne: 0.75, substring: 0.6, initials: 0.65, typo: 0.5, subsequence: 0.45 } as const;

/**
 * How well one query word matches one field, from 0 (not at all) to 1 (exact word).
 *   exact word 1 · word start 0.85 (one letter: 0.75, last word only) · substring 0.6 (3+ letters)
 *   initials 0.65 (2-4 letters) · typo 0.5 (4+ letters) · letters in order 0.45 (3+ letters)
 * `isLast` marks the word still being typed: only it may match from a single letter.
 */
export function scoreToken(token: string, fieldWords: readonly string[], fieldText: string, isLast = false, initials = ""): number {
  const n = token.length;
  let best = 0;
  const prefixOk = n >= 2 || isLast;
  for (const w of fieldWords) {
    if (w === token) return SCORE.exact;
    if (prefixOk && w.startsWith(token)) best = n >= 2 ? SCORE.prefix : SCORE.prefixOne;
  }
  if (best >= SCORE.prefixOne) return best;

  if (n >= 2 && n <= 4 && initials.length >= n && initials.startsWith(token)) best = SCORE.initials;

  if (n >= 4) {
    const max = n >= 7 ? 2 : 1;
    for (const w of fieldWords) {
      if (damerau(token, w.slice(0, n + 1), max) <= max || damerau(token, w, max) <= max) {
        best = Math.max(best, SCORE.typo);
        break;
      }
    }
  }
  if (n >= 3 && best < SCORE.typo) {
    for (const w of fieldWords) {
      if (isSubsequence(token, w)) {
        best = Math.max(best, SCORE.subsequence);
        break;
      }
    }
  }
  if (n >= 3 && best < SCORE.substring && fieldText.includes(token)) best = Math.max(best, SCORE.substring);
  return best;
}

// ---------------------------------------------------------------- documents

export interface QuickDocInput {
  title: string;
  url: string;
  domain: string;
  tags?: readonly string[] | null;
  groupName?: string | null;
  notes?: string | null;
  description?: string | null;
  category?: string | null;
  contentType?: string | null;
}

export interface PreparedDoc {
  fields: PreparedField[];
}

/** Fold and split every searchable field once, so queries only compare words. */
export function prepareQuickDoc(d: QuickDocInput): PreparedDoc {
  return {
    fields: [
      makeField("title", FIELD_WEIGHTS.title, d.title),
      makeField("domain", FIELD_WEIGHTS.domain, d.domain),
      makeField("tags", FIELD_WEIGHTS.tags, d.tags?.join(" ")),
      makeField("group", FIELD_WEIGHTS.group, d.groupName),
      makeField("notes", FIELD_WEIGHTS.notes, d.notes),
      makeField("category", FIELD_WEIGHTS.category, `${d.category ?? ""} ${d.contentType ?? ""}`, false),
      makeField("description", FIELD_WEIGHTS.description, d.description, false),
      makeField("url", FIELD_WEIGHTS.url, d.url.replace(/^https?:\/\//i, ""), false),
    ],
  };
}

export interface QuickHit {
  score: number;
  /** Best field per query word, e.g. ["title", "domain"]. */
  matchedOn: string[];
}

/**
 * Score a prepared document against the query words (already folded, from `words()`).
 * Every word must match somewhere, except a lone letter that isn't the last word (it only counts
 * when it matches exactly), so "a d" still finds "d…". Returns null when it doesn't match.
 */
export function quickScore(tokens: readonly string[], doc: PreparedDoc): QuickHit | null {
  let total = 0;
  let matchedAny = false;
  const matched: string[] = [];
  const lastIdx = tokens.length - 1;
  for (let i = 0; i <= lastIdx; i++) {
    const token = tokens[i]!;
    const isLast = i === lastIdx;
    let best = 0;
    let bestField = "";
    for (const f of doc.fields) {
      const s = scoreToken(token, f.words, f.text, isLast, f.initials) * f.weight;
      if (s > best) {
        best = s;
        bestField = f.name;
      }
    }
    if (best === 0) {
      if (token.length === 1 && !isLast) continue;
      return null;
    }
    matchedAny = true;
    total += best;
    if (!matched.includes(bestField)) matched.push(bestField);
  }
  return matchedAny ? { score: total, matchedOn: matched } : null;
}

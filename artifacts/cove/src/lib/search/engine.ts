// Instant, on-device search over the whole library. Pure (no React, no network) so it can be unit tested.
// It reads the same field weights, word-start/initials/typo rules and visit-history lift as the server
// (both come from @workspace/search-core), so the two tiers rank alike and can be merged.
import { frecency, prepareQuickDoc, quickScore, words, type PreparedDoc } from "@workspace/search-core";
import type { SearchIndexItem } from "@workspace/api-client-react";

/** Words the server drops from a query ("find my saved links"). */
const FILLER = new Set(["saved", "added", "link", "links", "bookmark", "bookmarks", "find", "my"]);
/** Filters the on-device search can apply itself. */
const LOCAL_KEYS = new Set(["tag", "group", "in", "site", "domain"]);
/** Every filter the server understands; any other one means "let the server do it". */
const SERVER_KEYS = "group|site|domain|tag|year|type|category|cat|in|has|lang|is";
const KV = new RegExp(`(^|\\s)(-?)(${SERVER_KEYS}):(?:"([^"]*)"|(\\S+))`, "gi");
/** Natural-language dates and sorts are understood by the server only. */
const NATURAL = /\b(today|yesterday|this (week|month|year)|last (week|month|year)|(last|past) \d+|older than|(from|in|saved|added) (19|20)\d\d|most (visited|used|opened)|least visited|rarely|recently|newest|latest|oldest|never (opened|visited|used)|unopened|unvisited|broken|dead links?|pinned|popular|frequently)\b/i;

export interface LocalQuery {
  /** Folded words to match. */
  tokens: string[];
  tags: string[];
  groups: string[];
  sites: string[];
  /** Phrases, OR, exclusions, dates and the like: only the server can answer these. */
  serverOnly: boolean;
}

export function parseLocalQuery(raw: string): LocalQuery {
  const out: LocalQuery = { tokens: [], tags: [], groups: [], sites: [], serverOnly: false };
  let rest = ` ${raw} `;
  rest = rest.replace(KV, (_m, _lead: string, neg: string, key: string, quoted: string | undefined, bare: string | undefined) => {
    const k = key.toLowerCase();
    const v = (quoted ?? bare ?? "").trim().toLowerCase();
    if (neg || !LOCAL_KEYS.has(k)) out.serverOnly = true;
    else if (v) {
      if (k === "tag") out.tags.push(v);
      else if (k === "group" || k === "in") out.groups.push(v);
      else out.sites.push(v.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, ""));
    }
    return " ";
  });
  if (/["|]|(^|\s)-\S|\b(OR|AND|NOT)\b|&&/.test(rest) || NATURAL.test(rest)) out.serverOnly = true;
  out.tokens = words(rest.replace(/\bshow me\b/gi, " ")).filter((w) => !FILLER.has(w)).slice(0, 8);
  return out;
}

interface Entry {
  item: SearchIndexItem;
  doc: PreparedDoc;
  tags: string[];
  group: string;
  domain: string;
  created: number;
  visited: number;
}

export interface LocalHit {
  item: SearchIndexItem;
  score: number;
  matchedOn: string[];
}

export interface LocalResult {
  hits: LocalHit[];
  /** The words searched for (for highlighting), without filters. */
  text: string;
  serverOnly: boolean;
}

export class SearchEngine {
  private entries: Entry[] = [];
  private groupNames = new Set<string>();

  get size(): number {
    return this.entries.length;
  }

  get items(): SearchIndexItem[] {
    return this.entries.map((e) => e.item);
  }

  clear(): void {
    this.entries = [];
    this.groupNames = new Set();
  }

  /** Fold and split every searchable field once; queries then only compare words. */
  load(items: readonly SearchIndexItem[]): void {
    this.entries = items.map((item) => ({
      item,
      doc: prepareQuickDoc({
        title: item.title || item.domain, url: item.url, domain: item.domain, tags: item.tags, groupName: item.groupName ?? (item.inbox ? "Inbox" : null),
        notes: item.notes, description: item.description, category: item.category, contentType: item.contentType,
      }),
      tags: item.tags.map((t) => t.toLowerCase()),
      group: (item.groupName ?? "").toLowerCase(),
      domain: item.domain.toLowerCase(),
      created: new Date(item.createdAt).getTime(),
      visited: item.lastVisitedAt ? new Date(item.lastVisitedAt).getTime() : 0,
    }));
    this.groupNames = new Set(this.entries.map((e) => e.group).filter(Boolean));
  }

  /** The most used links, for an empty search when the server can't answer. */
  top(limit: number): SearchIndexItem[] {
    return this.entries.slice(0, limit).map((e) => e.item);
  }

  query(raw: string, limit = 12, now = Date.now()): LocalResult {
    const q = parseLocalQuery(raw);
    const text = q.tokens.join(" ");
    if (q.serverOnly) return { hits: [], text, serverOnly: true };

    const group = q.groups.length ? q.groups[q.groups.length - 1]! : null;
    const exactGroup = group !== null && this.groupNames.has(group);
    const hits: LocalHit[] = [];
    for (const e of this.entries) {
      if (group !== null && (exactGroup ? e.group !== group : !e.group.includes(group))) continue;
      if (q.tags.length && !q.tags.every((t) => e.tags.some((x) => x === t || x.startsWith(t)))) continue;
      if (q.sites.length && !q.sites.every((s) => e.domain === s || e.domain.endsWith(`.${s}`) || e.domain.includes(s))) continue;
      const lift = frecency({ visitCount: e.item.visitCount, lastVisitedAt: e.visited || null, createdAt: e.created, pinned: e.item.pinned }, now);
      if (!q.tokens.length) {
        hits.push({ item: e.item, score: lift, matchedOn: [] });
        continue;
      }
      const hit = quickScore(q.tokens, e.doc);
      if (hit) hits.push({ item: e.item, score: Math.round((hit.score + lift) * 100) / 100, matchedOn: hit.matchedOn });
    }
    hits.sort((a, b) => b.score - a.score);
    return { hits: hits.slice(0, limit), text, serverOnly: false };
  }
}

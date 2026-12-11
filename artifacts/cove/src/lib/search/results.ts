// Turning on-device hits into Spotlight rows, and merging them with the server's answer.
import { rrfMerge } from "@workspace/search-core";
import type { Dial, SearchIndexItem, SearchPassage } from "@workspace/api-client-react";

export type ResultItem = { dial: Dial; matchedOn?: string[]; passage?: SearchPassage | null; searchPinned?: boolean };

/** A full Dial from the slim on-device record. Fields the index doesn't hold get neutral values. */
export function toDial(i: SearchIndexItem): Dial {
  return {
    id: i.id, groupId: null, groupName: i.groupName, url: i.url, title: i.title, description: i.description, notes: i.notes, inbox: i.inbox,
    domain: i.domain, faviconUrl: i.faviconUrl, thumbnailUrl: null, thumbnailSource: "none", siteColor: null, siteDark: null, siteLayout: null,
    category: i.category, contentType: i.contentType, tags: i.tags, pinned: i.pinned, position: 0, visitCount: i.visitCount,
    lastVisitedAt: i.lastVisitedAt, createdAt: i.createdAt, updatedAt: i.createdAt, healthStatus: "unchecked", httpStatus: null, finalUrl: null,
    healthCheckedAt: null, healthNote: null, enrichmentStatus: "done", collectionIds: [],
  };
}

export function localItems(hits: ReadonlyArray<{ item: SearchIndexItem; matchedOn: string[] }>): ResultItem[] {
  return hits.map((h) => ({ dial: toDial(h.item), matchedOn: h.matchedOn }));
}

/**
 * Merge the server's ranking with the on-device one. Links in both rise; the server's version of a
 * link (full details, passage, pin) wins. The result that was on top while only the on-device answer
 * was showing stays on top when the server agrees it belongs near the top, so the list doesn't jump
 * when the server answer lands. A link pinned to this search always goes first.
 */
export function mergeResults(o: { server: ResultItem[]; local: ResultItem[]; stableTopId?: string | null; limit: number }): ResultItem[] {
  const { server, local, stableTopId, limit } = o;
  if (!local.length) return server.slice(0, limit);
  if (!server.length) return local.slice(0, limit);
  const pinned = server[0]?.searchPinned === true ? server[0].dial.id : null;
  const stable = pinned ?? (stableTopId != null && server.slice(0, 3).some((r) => r.dial.id === stableTopId) ? stableTopId : null);
  return rrfMerge([server, local], (r) => r.dial.id, { weights: [1.2, 1], stableTopId: stable, limit });
}

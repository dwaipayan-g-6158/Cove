import type { Dial } from "../library";

let nextId = 1;

/** A complete Dial row for search tests. */
export function dial(p: Partial<Dial> & { title: string; url: string }): Dial {
  const domain = new URL(p.url).hostname.replace(/^www\./, "");
  return {
    id: String(nextId++), userId: "u", groupId: null, normalizedUrl: p.url, titleLocked: false, description: null, notes: null, inbox: false,
    domain, faviconUrl: null, thumbnailUrl: null, thumbnailSource: "none", siteColor: null, siteDark: null, category: null, contentType: null,
    tags: [], pinned: false, position: 0, visitCount: 0, lastVisitedAt: null, healthStatus: "ok", httpStatus: 200, finalUrl: null,
    healthCheckedAt: null, healthNote: null, enrichmentStatus: "done", pageText: null, lang: null, siteLayout: null, initials: null,
    createdAt: new Date("2025-06-01"), updatedAt: new Date("2025-06-01"), ...p,
  } as Dial;
}

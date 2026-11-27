// Local Spotlight index: the most-opened part of the library is kept in
// localStorage so Spotlight shows results instantly on open and keeps working
// when the network (or the server) is unavailable, e.g. in the desktop app.
import { useEffect, useState } from "react";
import { listDials, type Dial } from "@workspace/api-client-react";

const KEY = "cove:spotlight-index:v1";
const MAX_ITEMS = 500;
const REFRESH_MS = 5 * 60 * 1000;

type Stored = { savedAt: number; items: Dial[] };

function read(): Stored | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Stored;
    return Array.isArray(v.items) ? v : null;
  } catch {
    return null;
  }
}

function write(items: Dial[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ savedAt: Date.now(), items } satisfies Stored));
  } catch {
    // Storage full or disabled: Spotlight still works online, just without the local copy.
  }
}

export function clearSpotlightIndex(): void {
  localStorage.removeItem(KEY);
}

/** Cached dials, refreshed from the server in the background when stale. */
export function useSpotlightIndex(): Dial[] {
  const [items, setItems] = useState<Dial[]>(() => read()?.items ?? []);
  useEffect(() => {
    const cached = read();
    if (cached && Date.now() - cached.savedAt < REFRESH_MS) return;
    let cancelled = false;
    listDials({ sort: "most_visited", limit: MAX_ITEMS })
      .then((page) => {
        if (cancelled) return;
        write(page.items);
        setItems(page.items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return items;
}

function norm(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}

/** Plain-text match over title, domain, tags, notes and URL. Used only when the server can't answer. */
export function searchLocal(items: Dial[], query: string, limit = 12): Dial[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return items.slice(0, limit);
  const scored: { d: Dial; score: number }[] = [];
  for (const d of items) {
    const title = norm(d.title);
    const domain = norm(d.domain);
    const rest = norm(`${d.tags.join(" ")} ${d.category ?? ""} ${d.groupName ?? ""} ${d.notes ?? ""} ${d.url}`);
    let score = 0;
    let all = true;
    for (const w of words) {
      if (title.startsWith(w)) score += 6;
      else if (title.includes(w)) score += 4;
      else if (domain.includes(w)) score += 3;
      else if (rest.includes(w)) score += 1;
      else {
        all = false;
        break;
      }
    }
    if (all) scored.push({ d, score: score + Math.min(d.visitCount, 50) / 50 });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.d);
}

// Two-tier search for Spotlight:
//   1. instant: the on-device copy of the whole library answers on every keystroke;
//   2. deep: the server (filters, phrases, page text, meaning-based) answers a moment later.
// The two answers are merged without moving the top result, and a non-empty search never shows an
// empty list while the server is thinking, offline, or failing.
import { useDeferredValue, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import {
  getSearchDialsQueryKey, recordSearchSelection, useGetMe, useSearchDials, type SearchFilter, type SearchWiden,
} from "@workspace/api-client-react";
import { useDebounced } from "@/lib/cove";
import { searchIndex } from "./index-store";
import { localItems, mergeResults, toDial, type ResultItem } from "./results";

export type SearchSource = "none" | "local" | "merged" | "server";

export interface UseSearchResult {
  items: ResultItem[];
  /** The words to highlight (filters removed). */
  text: string;
  source: SearchSource;
  /** The server hasn't answered this exact query yet. */
  pending: boolean;
  /** The server request is in flight (for a spinner). */
  fetching: boolean;
  /** The server answered, or failed: nothing more is coming. */
  settled: boolean;
  /** Settled with nothing to show. */
  noResults: boolean;
  /** The server failed and the on-device copy is answering. */
  offline: boolean;
  /** The server's answer is the one being shown (pins and hide-site actions make sense). */
  fromServer: boolean;
  filters: SearchFilter[];
  widen: SearchWiden[];
  /** On-device copy size (0 until it has loaded). */
  indexed: number;
}

const NONE: SearchFilter[] = [];
const NONE_WIDEN: SearchWiden[] = [];

export function useSearch(o: { query: string; enabled: boolean; limit: number; refreshSignal?: number; serverDelay?: number }): UseSearchResult {
  const { enabled, limit, refreshSignal = 0, serverDelay = 120 } = o;
  const trimmed = o.query.trim();
  const active = enabled && trimmed.length > 0;

  // Load the on-device copy for this account, and re-check it each time Spotlight is shown.
  const me = useGetMe();
  const userId = me.data?.id;
  useEffect(() => {
    if (userId) void searchIndex.ensure(userId);
  }, [userId, refreshSignal]);
  const revision = useSyncExternalStore(searchIndex.subscribe, searchIndex.getRevision);

  // Instant tier. Deferred so a big library never blocks typing.
  const deferred = useDeferredValue(trimmed);
  const local = useMemo(
    () => (enabled && deferred ? searchIndex.engine.query(deferred, limit) : null),
    // `revision` changes when the on-device copy is (re)loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, deferred, limit, revision],
  );

  // Deep tier.
  const dq = useDebounced(trimmed, serverDelay);
  const params = { q: dq, limit };
  const search = useSearchDials(params, {
    query: { enabled: active && dq.length > 0, queryKey: getSearchDialsQueryKey(params), placeholderData: (p) => p, retry: 1 },
  });
  const fresh = !!search.data && !search.isPlaceholderData && dq === trimmed && search.data.query === trimmed;
  const failed = search.isError && dq === trimmed;
  const settled = active && (fresh || failed);

  // The top result shown for this exact query, kept on top when the server's answer lands.
  const shown = useRef<{ q: string; id: number | null }>({ q: "", id: null });

  const { items, source } = useMemo((): { items: ResultItem[]; source: SearchSource } => {
    if (!active) return { items: [], source: "none" };
    const serverItems: ResultItem[] = (search.data?.results ?? []).map((r) => ({
      dial: r.dial, matchedOn: r.matchedOn, passage: r.passage, searchPinned: r.searchPinned,
    }));
    const localList = local && !local.serverOnly ? localItems(local.hits) : [];
    if (fresh) {
      if (!localList.length) return { items: serverItems, source: "server" };
      const stableTopId = shown.current.q === trimmed ? shown.current.id : null;
      const merged = mergeResults({ server: serverItems, local: localList, stableTopId, limit });
      return { items: merged, source: serverItems.length ? "merged" : "local" };
    }
    if (local && !local.serverOnly) return { items: localList, source: "local" };
    // Phrases, OR, dates and other server-only syntax: keep the last server answer while the next one loads.
    return search.data ? { items: serverItems, source: "server" } : { items: [], source: "none" };
  }, [active, search.data, local, fresh, trimmed, limit]);

  useEffect(() => {
    shown.current = { q: trimmed, id: items[0]?.dial.id ?? null };
  });

  const noResults = settled && items.length === 0;
  const text = fresh ? search.data!.text : local?.text ?? "";
  return {
    items,
    text,
    source,
    pending: active && !settled,
    fetching: active && search.isFetching,
    settled,
    noResults,
    offline: failed && source === "local",
    fromServer: fresh && source !== "local",
    filters: fresh ? search.data!.filters : NONE,
    widen: fresh ? search.data!.widen : NONE_WIDEN,
    indexed: searchIndex.engine.size,
  };
}

/** Changes whenever the on-device copy of the library is (re)loaded. */
export function useIndexRevision(): number {
  return useSyncExternalStore(searchIndex.subscribe, searchIndex.getRevision);
}

/** The most used links from the on-device copy: shown when the server can't answer an empty search. */
export function useLocalTop(limit: number, enabled: boolean): ResultItem[] {
  const revision = useIndexRevision();
  return useMemo(
    () => (enabled ? searchIndex.engine.top(limit).map((i) => ({ dial: toDial(i) })) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, limit, revision],
  );
}

/** Remember that this link was opened for this query, so it ranks higher next time. Never blocks or throws. */
export function rememberSelection(query: string, dialId: number): void {
  const q = query.trim();
  if (!q || q.length > 300) return;
  void recordSearchSelection({ query: q, dialId }).catch(() => undefined);
}

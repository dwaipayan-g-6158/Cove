export const POLL_MS = 4_000;
/** How long one unchanged pending state is read for before the page stops asking: the server's background work has died, or it is very slow. */
export const GIVE_UP_MS = 3 * 60_000;

/**
 * A refetchInterval for a query whose answer says "still being fetched" (a link's enrichment is pending or processing). It asks again every
 * POLL_MS while that holds, and stops when
 *  - nothing is pending any more,
 *  - the last read failed (a link deleted from another tab or device answers 404 every time), or
 *  - the same pending state has been seen for GIVE_UP_MS. `stateOf` names that state: when it changes (the server moved on, or a new Refresh began)
 *    the allowance starts again. It is measured on this page's clock, so a wrong clock on the device or the server does not matter.
 * `stateOf` returns null when nothing is pending. Make one poller for each place that polls: it remembers each query it was asked about.
 */
export function pendingPoller<T>(stateOf: (data: T | undefined) => string | null, now: () => number = Date.now) {
  const seen = new Map<string, { state: string; since: number }>();
  return (query: { queryHash: string; state: { data: T | undefined; status: string } }): number | false => {
    const state = query.state.status === "error" ? null : stateOf(query.state.data);
    if (state === null) {
      seen.delete(query.queryHash);
      return false;
    }
    const was = seen.get(query.queryHash);
    const entry = was && was.state === state ? was : { state, since: now() };
    seen.set(query.queryHash, entry);
    return now() - entry.since > GIVE_UP_MS ? false : POLL_MS;
  };
}

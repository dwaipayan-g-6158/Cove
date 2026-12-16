const KEY = "cove:chunk-reload";
const WINDOW_MS = 60_000;

/** Reload this tab, at most once a minute (the session remembers when). Returns whether a reload was started. */
export function reloadOnce(
  win: { location: { reload(): void } } = window,
  storage: Pick<Storage, "getItem" | "setItem"> = sessionStorage,
  now: () => number = Date.now,
): boolean {
  try {
    if (now() - Number(storage.getItem(KEY) ?? 0) < WINDOW_MS) return false;
    storage.setItem(KEY, String(now()));
  } catch {
    return false; // cannot remember that it reloaded, so it must not: a broken build would loop
  }
  win.location.reload();
  return true;
}

/**
 * A tab opened before a deploy asks for a page script the new build no longer serves. Reload once so the tab lands on the new build:
 * the page keeps waiting meanwhile. If a reload was just tried, the original error goes on to the error boundary.
 * Only a page's own import goes through this: the idle prefetch failing on a flaky network must never reload a tab.
 */
export function recoverChunkLoad<T>(load: () => Promise<T>, reload: () => boolean = reloadOnce): () => Promise<T> {
  return () => load().catch((err: unknown) => (reload() ? new Promise<never>(() => {}) : Promise.reject(err)));
}

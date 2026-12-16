const KEY = "cove:chunk-reload";
const WINDOW_MS = 60_000;

/** A page's script could not be loaded and the tab has already been reloaded (or cannot be) to fix that. */
export class ChunkLoadError extends Error {
  constructor(cause: unknown) {
    super("A page's script failed to load", { cause });
    this.name = "ChunkLoadError";
  }
}

/**
 * Reload this tab, at most once a minute (the session remembers when), and not while the browser is offline: an offline reload
 * would only bounce the user out of the app. Returns whether a reload was started.
 */
export function reloadOnce(
  win: { location: { reload(): void } } = window,
  storage: Pick<Storage, "getItem" | "setItem"> = sessionStorage,
  now: () => number = Date.now,
  online: () => boolean = () => navigator.onLine !== false,
): boolean {
  if (!online()) return false;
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
 * the page keeps waiting meanwhile. If a reload was just tried, or the browser is offline, a ChunkLoadError goes on to the error boundary.
 * Only a page's own import goes through this: the idle prefetch failing on a flaky network must never reload a tab.
 */
export function recoverChunkLoad<T>(load: () => Promise<T>, reload: () => boolean = reloadOnce): () => Promise<T> {
  return () => load().catch((err: unknown) => (reload() ? new Promise<never>(() => {}) : Promise.reject(new ChunkLoadError(err))));
}

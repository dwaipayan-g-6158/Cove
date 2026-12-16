type Schedule = (run: () => void) => void;

/** The browser's Data Saver / "reduce data usage" setting. Only Chromium-based browsers report it; elsewhere this is false. */
export function browserSavesData(): boolean {
  return Boolean((globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection?.saveData);
}

/** Run `run` once the browser is idle: requestIdleCallback with a deadline, or a timer where it does not exist (Safari). */
export const whenIdle: Schedule = (run) => {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => run(), { timeout: 5_000 });
  else setTimeout(run, 2_000);
};

/** The built scripts and styles (/assets/*) among the page's resource URLs, once each. */
export function assetUrls(names: string[], origin: string): string[] {
  const keep = (name: string) => {
    try {
      const url = new URL(name);
      return url.origin === origin && url.pathname.startsWith("/assets/");
    } catch {
      return false;
    }
  };
  return [...new Set(names)].filter(keep);
}

const loadedAssets = (): string[] =>
  typeof performance === "undefined" || typeof location === "undefined" ? [] : assetUrls(performance.getEntriesByType("resource").map((r) => r.name), location.origin);

type Deps = { schedule: Schedule; saveData: () => boolean; loadedAssets: () => string[]; get: (url: string) => Promise<unknown> };

/**
 * Ask for every page's script once the browser is idle. The service worker caches a script only when a request passes through it,
 * so a page never opened online would be missing offline. A page that fails to load here is ignored: opening it asks again.
 * On a first visit the page's own script and styles loaded before the worker took over, so they are asked for again (from the browser's cache,
 * they are immutable): this time through the worker, which keeps them.
 */
export function prefetchWhenIdle(loaders: (() => Promise<unknown>)[], deps: Partial<Deps> = {}): void {
  const { schedule = whenIdle, saveData = browserSavesData, loadedAssets: assets = loadedAssets, get = (url: string) => fetch(url) } = deps;
  if (saveData()) return; // a person on Data Saver does not want every page downloaded in the background
  schedule(() => {
    for (const load of loaders) void load().catch(() => undefined);
    for (const url of assets()) void get(url).catch(() => undefined);
  });
}

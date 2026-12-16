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

/**
 * Ask for every page's script once the browser is idle. The service worker caches a script only when a request passes through it,
 * so a page never opened online would be missing offline. A page that fails to load here is ignored: opening it asks again.
 */
export function prefetchWhenIdle(loaders: (() => Promise<unknown>)[], schedule: Schedule = whenIdle, saveData: () => boolean = browserSavesData): void {
  if (saveData()) return; // a person on Data Saver does not want every page downloaded in the background
  schedule(() => {
    for (const load of loaders) void load().catch(() => undefined);
  });
}

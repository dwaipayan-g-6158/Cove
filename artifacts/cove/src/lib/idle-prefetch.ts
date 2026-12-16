type Schedule = (run: () => void) => void;

/** Run `run` once the browser is idle: requestIdleCallback with a deadline, or a timer where it does not exist (Safari). */
export const whenIdle: Schedule = (run) => {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => run(), { timeout: 5_000 });
  else setTimeout(run, 2_000);
};

/**
 * Ask for every page's script once the browser is idle. The service worker caches a script only when a request passes through it,
 * so a page never opened online would be missing offline. A page that fails to load here is ignored: opening it asks again.
 */
export function prefetchWhenIdle(loaders: (() => Promise<unknown>)[], schedule: Schedule = whenIdle): void {
  schedule(() => {
    for (const load of loaders) void load().catch(() => undefined);
  });
}

// Links opened from an installed iPhone/iPad web app show up in an in-app Safari view. Safari has an
// undocumented "x-safari-" prefix that asks the system to open the link in the Safari app instead.
// Nothing here runs anywhere else (browser tabs, Android, desktop), and if the app is still in front
// shortly after the attempt, the link is opened the old way so a tap never goes nowhere.

export interface BrowserEnv {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  navigatorStandalone: boolean | undefined; // iOS only: true inside a Home Screen web app
  displayModeStandalone: boolean;
}

export interface HandoffHooks {
  go(url: string): void;
  /** Calls back when the app goes to the background; returns the unsubscribe. */
  onLeave(cb: () => void): () => void;
  later(cb: () => void, ms: number): void;
  now(): number;
  isVisible(): boolean;
}

/** Long enough for Safari to take over, short enough that the tap's permission to open a window is still valid. */
export const HANDOFF_WAIT_MS = 900;
/** A timer that wakes this much later than planned means the app was frozen in the background: Safari did take the link. */
export const MAX_LATE_MS = 400;

function isIosHomeScreenApp(env: BrowserEnv): boolean {
  // iPadOS reports itself as a Mac, so it is told apart by its touch screen.
  const ios = /iPad|iPhone|iPod/.test(env.userAgent) || (env.platform === "MacIntel" && env.maxTouchPoints > 1);
  return ios && (env.navigatorStandalone === true || env.displayModeStandalone);
}

/** "x-safari-https://…" for an http(s) link opened from an installed iPhone/iPad app; null anywhere else. */
export function safariHandoffUrl(url: string, env: BrowserEnv): string | null {
  if (!isIosHomeScreenApp(env) || !/^https?:\/\//i.test(url)) return null;
  return `x-safari-${url}`;
}

export function handOffToSafari(handoffUrl: string, fallback: () => void, hooks: HandoffHooks): void {
  let left = false;
  const stop = hooks.onLeave(() => { left = true; });
  const started = hooks.now();
  hooks.go(handoffUrl);
  hooks.later(() => {
    stop();
    const lateBy = hooks.now() - started - HANDOFF_WAIT_MS;
    if (!left && hooks.isVisible() && lateBy <= MAX_LATE_MS) fallback();
  }, HANDOFF_WAIT_MS);
}

export function currentBrowserEnv(): BrowserEnv {
  return {
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    navigatorStandalone: (navigator as Navigator & { standalone?: boolean }).standalone,
    displayModeStandalone: window.matchMedia?.("(display-mode: standalone)").matches ?? false,
  };
}

export const windowHooks: HandoffHooks = {
  go: (url) => { window.location.href = url; },
  onLeave: (cb) => {
    const onVisibility = () => { if (document.visibilityState === "hidden") cb(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", cb);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", cb);
    };
  },
  later: (cb, ms) => { window.setTimeout(cb, ms); },
  now: () => Date.now(),
  isVisible: () => document.visibilityState === "visible",
};

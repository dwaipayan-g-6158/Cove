# Faster first load: Design

Date: 2026-12-17. Theme 4 of "Cove: suggested improvements" (item 4). Branch `perf/lazy-pages`, stacked on `fix/sweep-open-bugs` (PR #13).

## Problem

`artifacts/cove/src/App.tsx` imports every page eagerly, so a first visit downloads the whole app as one script before anything draws: `index-*.js` is 1,198.13 kB (368.23 kB gzip) on this branch's parent, and Vite warns about the chunk size. Vault (superadmin only), Assistant, Import, Restore and Settings (1,067 lines) are rarely the first page anyone opens. A signed-out visitor on the landing page downloads all of it too.

Measured on Development at the branch point (cold cache, saved sign-in, 7 runs, `/spotlight` until the search box is visible): median **944 ms**, **1,170 kB** of script in **1** file.

## Decisions

- **Lazy pages:** `React.lazy` for Inbox, Library, Collections (list and detail), Rediscover, Health, Assistant, Restore, Import, Settings and the Vault pages. Home and `/spotlight` stay eager: Home is where a signed-in user lands, and the desktop tray window must stay instant. The public pages (landing, welcome, shared group, sign-in frame), Recover and Not found stay eager too: they are what a signed-out visitor sees first and they are small.
- **One module, one list:** `src/lib/lazy-pages.ts` holds the loaders and builds the lazy components from them, so the list of chunks to prefetch cannot drift from the list of lazy pages.
- **Fallback:** a `Suspense` inside the shell and inside `RoutedErrorBoundary`, so the sidebar stays put and a failed chunk load reaches the error boundary. The fallback is the Cove mark, sized for the content area (the full-viewport `Splash` would make the content area scroll).
- **Offline:** `public/sw.js` caches `/assets/*` only once a request for it passes through it, so a chunk the user never opened would be missing offline. After the app has drawn and the browser is idle, the app requests every lazy chunk (`requestIdleCallback`, with a timer where it does not exist). The prefetch starts inside the activated app, not on the landing or sign-in pages. `sw.js` is unchanged.
- **Open tabs after a deploy:** a tab that has the old entry script and opens a page it never loaded asks for a chunk the new build no longer serves. The page's own import (not the idle prefetch) reloads the tab once, so it lands on the new build; a second failure within a minute is left to the error boundary, so a really broken build cannot loop. Vite's `vite:preloadError` is not used: it also fires when the idle prefetch fails, which would reload a tab in the background. Before this change an open tab could not hit this, so it is part of this change.

## Out of scope

Splitting vendor libraries (`manualChunks`), preloading on hover, bumping the service worker's cache name, and the Production rollout.

## Verification

- A source-level guard (`App.tsx` has no static import of a lazy page; Home, Spotlight, public, Recover and Not found are still static).
- `pnpm run build`: the entry chunk is smaller than 1,198.13 kB (368.23 kB gzip).
- `e2e/pwa.spec.ts` on a production build (`vite preview`): after a load and a reload, every script and stylesheet the build produced is in the service worker's cache. Written first, it fails on the lazy build without the prefetch.
- The existing browser specs on the dev server (layout, pills, refresh-toast, search-settings, silent-failures, not-found, hit-area, drawer-refresh).
- Spotlight timing on Development before and after, same method as the baseline above.

## Result

| | before | after |
| --- | --- | --- |
| entry script (`index-*.js`) | 1,198.13 kB (368.23 kB gzip) | 916.14 kB (288.20 kB gzip): −282 kB, −23.5% (−80.0 kB gzip) |
| `/spotlight` cold load on Development, script downloaded | 1,170 kB | 894 kB (−24%) |
| `/spotlight` cold load on Development, time until the search box shows (median of 7) | 966 and 964 ms | 971 and 964 ms |

- The time did not improve: on a fast link the page waits for requests, not for the 276 kB. The saving shows on slow links, and a signed-out visitor on the landing page no longer downloads the app at all. A signed-in user still ends up with the same bytes: the idle prefetch fetches the other pages after Home has drawn, so the download is deferred, not avoided. The two timings per column are an interleaved A/B on Development (eager build, then lazy build, two runs each); a first baseline of 944 ms was a lucky run.
- New chunks: assistant 128.75 kB, settings 62.28, library 25.19, vault 19.24, collections 13.09, health 10.14, import 7.75, restore 6.95, rediscover 5.63, inbox 5.13, plus two small shared ones. The entry script still has Home, Spotlight, the public pages and all vendor code; splitting vendor code is a separate change.
- `e2e/pwa.spec.ts` on a production build: every script and stylesheet is in the service worker's cache after load and reload, and the Settings script loads offline. Without the prefetch that test lists the 12 lazy chunks as missing.

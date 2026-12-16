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

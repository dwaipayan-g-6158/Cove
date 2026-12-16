# Faster first load: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Smaller first download: rarely-first pages load on demand, and the service worker still has every page offline.

**Architecture:** `lib/lazy-pages.ts` is the one list of lazy pages (loaders plus the components built from them). `lib/idle-prefetch.ts` is a tiny pure unit that requests a list of loaders when the browser is idle, so `node:test` can cover it without a browser. `App.tsx` wraps the routes in `Suspense`.

**Tech Stack:** React 19, Vite, wouter, `node:test` via `tsx`, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-faster-first-load-design.md`

## Global Constraints

- Baseline on this branch before any change: `pnpm test` 402 pass, `pnpm run typecheck` exit 0, entry chunk `index-*.js` 1,198.13 kB (368.23 kB gzip).
- Home and `/spotlight` are never lazy.
- The service worker file is not edited.
- Browser specs run against `COVE_DATA=memory AUTH_MODE=dev` with explicit env (the checkout's `.env` is never edited). The production-build PWA specs run against `vite preview` on a free port with `COVE_URL` and `COVE_PWA_PROD=1`, like CI.
- The repo is public: `example.test` hosts only in tests and docs.
- Deploy to Development only, and only for the Spotlight timing check. Never Production.
- Stage by explicit path. Every commit ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Each change: write the test, run it, see it fail for the stated reason, make it pass, run the suite.

## Review Focus

- Home and `/spotlight` stay eager; a lazy page that is also imported by an eager module would silently stay in the entry chunk (check the build output, not only the guard).
- The `Suspense` fallback must not make the content area scroll or shift the shell, and a chunk that fails to load must reach the error boundary, not a blank page.
- The idle prefetch must not start on the landing or sign-in pages, and must not block the first render or compete with Home's own requests.
- `vite:preloadError` must reload at most once per tab session (no loop when the build is really broken).
- The offline test must fail when the prefetch is removed.

---

### Task 1: Rarely-first pages load on demand

**Files:** Create `artifacts/cove/src/lib/lazy-pages.ts`, `artifacts/cove/src/lazy-pages.test.ts`; modify `artifacts/cove/src/App.tsx`.

- [ ] **Step 1:** `lazy-pages.test.ts` reads `App.tsx`: no static `import … from "@/pages/<lazy page>"` for the ten lazy modules; static imports of `home`, `spotlight-page`, `public`, `recover`, `not-found` still present. Run `pnpm test`. Expected: fails (the ten modules are imported statically).
- [ ] **Step 2:** Create `lib/lazy-pages.ts` (loaders, lazy components, `pageLoaders`). In `App.tsx` import the components from it and wrap the shell's `<Switch>` in `<Suspense fallback={<PageFallback />}>` inside `RoutedErrorBoundary`. Expected: test passes; `pnpm run typecheck` exit 0.
- [ ] **Step 3:** `pnpm run build`. Expected: `index-*.js` below 1,198.13 kB, one extra chunk per lazy page. Record both numbers in the ledger. Run the layout and navigation browser specs on the dev server. Commit.

### Task 2: The service worker has every page offline

**Files:** Create `artifacts/cove/src/lib/idle-prefetch.ts`, `artifacts/cove/src/lib/idle-prefetch.test.ts`; modify `artifacts/cove/src/App.tsx`, `e2e/pwa.spec.ts`.

- [ ] **Step 1:** In `e2e/pwa.spec.ts`, in the production-build block: after load, reload and `controller`, poll until every `.js` and `.css` file in the build's `assets` directory is in the service worker's cache (directory from `COVE_DIST`, default `artifacts/cove/dist/public/assets`). Then go offline and open `/settings` by reload; the page must boot. Build, serve with `vite preview`, run it. Expected: fails (lazy chunks never requested).
- [ ] **Step 2:** `idle-prefetch.test.ts` with a fake scheduler: loaders are not called before the scheduler fires; all are called after; a loader that rejects does not stop the others and produces no unhandled rejection. Expected: fails (module missing).
- [ ] **Step 3:** Implement `idle-prefetch.ts` (`prefetchWhenIdle(loaders, schedule = whenIdle)`). In `App.tsx` add a small `PrefetchPages` inside the activated branch that calls it once. Expected: unit test passes; rebuild and rerun the PWA spec: passes. Commit.

### Task 3: An open tab recovers after a deploy

**Files:** Create `artifacts/cove/src/lib/chunk-recovery.ts`, `artifacts/cove/src/lib/chunk-recovery.test.ts`; modify `artifacts/cove/src/lib/lazy-pages.ts`, `e2e/pwa.spec.ts`.

- [ ] **Step 1:** `chunk-recovery.test.ts` with a fake window, storage and clock: `reloadOnce` reloads the first time, not again within a minute, and again after; with unusable storage it does not reload. `recoverChunkLoad(loader, reload)`: a loaded page passes through; a failed load stays pending while the reload happens; when no reload is allowed it rejects with the original error. Expected: fails (module missing).
- [ ] **Step 2:** In `e2e/pwa.spec.ts` (production block, service worker blocked, idle callback disabled so the prefetch does not take the request): abort the first request for the Settings chunk, open Settings by client-side navigation, expect the tab to reload and Settings to show. Run on `vite preview`. Expected: fails (error boundary instead).
- [ ] **Step 3:** Implement `chunk-recovery.ts` and wrap each lazy loader in `lazy-pages.ts` (not `pageLoaders`: the prefetch must never reload). Expected: unit and e2e pass. Commit.

### Task 4: Docs and closing checks

**Files:** modify `README.md` (one line on where the lazy list lives), this plan's ledger numbers in the spec.

- [ ] **Step 1:** Add the README line. Fill the spec's measurement table (entry chunk before and after, gzip, chunk count).
- [ ] **Step 2:** Closing checks below. Commit.

## Closing checks

- `pnpm test`, `pnpm run typecheck`, `pnpm run build`: exit 0.
- The eight browser specs of the CI list on the memory store, and `e2e/pwa.spec.ts` + `e2e/dev-proxy.spec.ts` on a production build: pass.
- Deploy to Development only; the same Spotlight timing run as the baseline (944 ms median, 1,170 kB): record the new numbers.

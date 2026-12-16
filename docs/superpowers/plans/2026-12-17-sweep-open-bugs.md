# Sweep's open bugs: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the sweep's open items: silent failures, 404 handling, tap targets, capture queueing, remote page cleanup, a sticking drawer, and a Report-Only CSP.

**Architecture:** Small, separate fixes, each led by a test that fails first. Server logic that needs a browser to exercise is moved behind a tiny pure unit (`lib/slots.ts`, `lib/spa-routes.ts`, `lib/csp.ts`) so `node:test` can reach it.

**Tech Stack:** React 19, TanStack Query, Radix UI, Tailwind, Express 5, `node:test` via `tsx`, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-sweep-open-bugs-design.md`

## Global Constraints

- Baseline on this branch before any change: `pnpm test` 380 pass, `pnpm run typecheck` exit 0.
- Browser specs run against `COVE_DATA=memory AUTH_MODE=dev` with explicit env (the checkout's `.env` is never edited). They skip unless the base URL is localhost, like `e2e/refresh-toast.spec.ts`.
- The repo is public: `example.test` hosts only in tests and docs.
- Deploy to Development only, and only if a check needs it. Never Production.
- Stage by explicit path. Every commit ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Each fix: write the test, run it, see it fail for the stated reason, make it pass, run the suite.

## Review Focus

- A queued capture that is aborted must not hold or leak a slot (`activeShots` returns to 0).
- `spa-routes.ts` must agree with `App.tsx`; `/`, `/home`, deep links with params and `/__catalyst/*` must not answer 404. `/api/*` unknown paths keep their JSON 404.
- The hit-area pseudo-element must not change layout, and must not steal clicks from a neighbouring control.
- The CSP must be Report-Only (no enforcing header) and must not break any page: the violation scan is the evidence.
- The drawer poll must stop once the dial is done or failed.

---

### Task 1: Silent failures show a toast

**Files:** Create `e2e/silent-failures.spec.ts`; modify `artifacts/cove/src/pages/settings.tsx`, `artifacts/cove/src/pages/collections.tsx`, `.github/workflows/tests.yml`.

- [ ] **Step 1:** Write the spec: for each of the three actions, `page.route` the request to `500 {error}`, perform the click, expect the error text as a toast. Run on the memory store. Expected: 3 fail (no toast).
- [ ] **Step 2:** Add `onError: (e) => toast.error(errMessage(e))` to the three `mutate` calls. Expected: 3 pass.
- [ ] **Step 3:** Add the spec to the `e2e-layout` command in `tests.yml`. Commit.

### Task 2: An unknown collection says "not found"

**Files:** `e2e/silent-failures.spec.ts` (a fourth case) or a new `e2e/not-found.spec.ts`; modify `artifacts/cove/src/pages/collections.tsx`.

- [ ] **Step 1:** Test: open `/collections/999999`. Expect text "not found" (any wording naming a missing collection), a link to Collections, and no "Try again" button. A mocked 500 on a real collection id still shows "Try again". Expected before the fix: the first fails.
- [ ] **Step 2:** In `CollectionDetailPage`, branch on `error instanceof ApiError && error.status === 404`. Expected: pass. Commit.

### Task 3: Unknown pages answer 404

**Files:** Create `artifacts/api-server/src/lib/spa-routes.ts`, `artifacts/api-server/src/lib/__tests__/spaRoutes.test.ts`, `artifacts/api-server/src/spa.test.ts`; modify `artifacts/api-server/src/app.ts`.

- [ ] **Step 1:** `spaRoutes.test.ts`: read `App.tsx`, collect every `path="..."`, expect the same set as `SPA_ROUTES` (patterns with `:param` and `*?`). `spa.test.ts`: chdir to a temp dir holding `public/index.html` before importing the app; `GET /home`, `/`, `/collections/12`, `/s/abc`, `/__catalyst/x` keep their current answers; `GET /nope` and `/assets/missing.js` answer 404 with the index body; `GET /api/nope` stays a JSON 404. Expected before: `/nope` is 200.
- [ ] **Step 2:** Implement `isSpaRoute(path)` and use it in the fallback. Expected: pass. Commit.

### Task 4: Checkboxes and switches are tappable

**Files:** Create `e2e/hit-area.spec.ts`; modify `artifacts/cove/src/components/ui/checkbox.tsx`, `switch.tsx`, `tests.yml`.

- [ ] **Step 1:** Spec: for a checkbox (select mode on Home) and a switch (Settings), `document.elementFromPoint` 10 px outside the visible edge must be the control, and the visible box size is unchanged. Expected before: fails.
- [ ] **Step 2:** Add `relative` and an `after:` pseudo-element extending 12 px each side. Expected: pass; the visible size assertion still passes. Commit.

### Task 5: A queued capture that was given up on never runs

**Files:** Create `artifacts/api-server/src/lib/slots.ts`, `artifacts/api-server/src/lib/__tests__/slots.test.ts`; modify `thumbnails.ts`, `routes/dials.ts`.

- [ ] **Step 1:** Tests for `createSlots(max)`: first `max` acquires resolve at once; the next waits and gets a slot on release; an aborted waiter resolves `false`, leaves the queue and does not take the next freed slot; `active` returns to 0. Expected before: module missing.
- [ ] **Step 2:** Implement, use it in `thumbnails.ts` (`screenshot(url, { signal })`), and abort on the route's deadline. Expected: pass. Commit.

### Task 6: Remote pages are closed before disconnect

**Files:** modify `thumbnails.ts`; create `artifacts/api-server/src/lib/__tests__/closeBrowser.test.ts`.

- [ ] **Step 1:** Test with a fake browser (`pages()`, `disconnect()`, `close()`): in remote mode every open page is closed before `disconnect`, a page whose close hangs does not delay disconnect past the close deadline, and in local mode `close()` is used. Expected before: pages are not closed.
- [ ] **Step 2:** Implement in `closeBrowser`. Expected: pass. Commit.

### Task 7: The drawer stops saying "processing"

**Files:** Create `e2e/drawer-refresh.spec.ts`; modify `artifacts/cove/src/components/dial-dialogs.tsx` only if Step 1 fails.

- [ ] **Step 1:** Spec: open the drawer, click Refresh, mock the refresh as "processing" and the next dial reads as "done". Expect the drawer's pending state to clear without reopening. Run it. If it passes, ledger "not reproduced" and stop. If it fails, continue.
- [ ] **Step 2:** `refetchInterval` 4 s while pending/processing on the drawer's `useGetDial`. Expected: pass. Commit.

### Task 8: Content-Security-Policy, Report-Only

**Files:** Create `artifacts/api-server/src/lib/csp.ts`, `artifacts/api-server/src/csp.test.ts`, `e2e/csp-report-only.spec.ts`; modify `app.ts`.

- [ ] **Step 1:** Unit test: `GET /` and `GET /api/healthz` carry `Content-Security-Policy-Report-Only` and no enforcing `Content-Security-Policy`; the policy names `'unsafe-inline'` in `style-src`, the Iconify and Google hosts, `frame-src 'self'`, `object-src 'none'`. Expected before: header missing.
- [ ] **Step 2:** Implement and wire into `app.ts`. Expected: pass.
- [ ] **Step 3:** Build, serve the production bundle from the API server (memory store, dev auth), run `e2e/csp-report-only.spec.ts` (visit every page, collect `securitypolicyviolation`). Expected: none. Fix the policy for any real violation; record the final list.
- [ ] **Step 4:** Commit. `e2e/catalyst-access-sweep.spec.ts:653` stays `test.fail`.

### Task 9: Sweep doc and closing checks

- [ ] **Step 1:** Update the statuses in `docs/catalyst-feature-sweep.md`: each fixed line says FIXED with the commit; the SmartBrowz line says what was changed and what is still a question for Catalyst.
- [ ] **Step 2:** `pnpm run typecheck`, `pnpm test`, `pnpm run build`, the browser specs. Commit.

## Closing checks

- [ ] `pnpm test` all green, `pnpm run typecheck` exit 0, `pnpm run build` exit 0.
- [ ] The new browser specs pass on the memory store; the existing four `e2e-layout` specs still pass.
- [ ] The Development deployment (if done) shows no CSP violations on Home, Settings and the sign-in page.

# Sweep's open bugs: Design

Date: 2026-12-17. Theme 3 of "Cove: suggested improvements" (items 2, 6, 7). Branch `fix/sweep-open-bugs`, stacked on `ci/safety-net` (PR #12).

## Problem

`docs/catalyst-feature-sweep.md` lists open items that were each re-checked at HEAD:

1. Three mutations fail silently: remove AI key and revoke token (`pages/settings.tsx`), remove a link from a collection (`pages/collections.tsx`). Each has `onSuccess` and no `onError`.
2. Unknown pages answer HTTP 200 (the SPA fallback in `app.ts`), and an unknown collection id offers "Try again" for a 404 that a retry cannot fix.
3. Checkboxes (16 px) and switches (36 x 20 px) are too small to tap.
4. `POST /dials/:id/thumbnail` with `source: "capture"` waits for a browser slot outside every deadline. The route answers 504 at 20 s, and the queued capture still runs later with nobody listening.
5. `closeBrowser` disconnects from a remote SmartBrowz browser without closing its pages.
6. A Refresh that runs past 20 s returns a dial still "processing"; the open drawer never re-reads it.
7. The app sends no Content-Security-Policy (sweep access-2, `test.fail` at `e2e/catalyst-access-sweep.spec.ts:653`).

## Decisions

- **Silent mutations:** add `onError: (e) => toast.error(errMessage(e))`, the pattern beside them. One Playwright spec mocks a 500 for each and expects the toast. It runs on the memory store, so it joins the `e2e-layout` list in `tests.yml`.
- **Collection 404:** an `ApiError` with status 404 renders a "not found" state with a link back to Collections and no retry. Other errors keep "Try again".
- **Unknown pages:** the server answers 404 with the same `index.html` body for any path that is not a client route, so the SPA still draws its own Not found page. The list of client routes lives in `api-server/src/lib/spa-routes.ts`; a test reads `artifacts/cove/src/App.tsx` and fails when a route is added there but not in the list (otherwise a new page would answer 404 on a hard reload).
- **Hit area:** a `::after` that extends the control's box by 12 px on each side (checkbox: 40 px square; switch: 44 px tall, 44 px wide). The visible size does not change. A Playwright check clicks 10 px outside the visible edge and expects the control to toggle.
- **Slot wait:** `screenshot(url, { signal })`. The slot gate moves into `lib/slots.ts` so it can be tested without a browser; a waiter whose signal aborts leaves the queue and never captures. The route aborts on its 20 s deadline. Enrichment passes no signal and keeps waiting (a bulk import must not time out in the queue).
- **Remote pages:** before `disconnect()` of a remote browser, close its open pages, each bounded by the existing close deadline. Whether SmartBrowz reaps idle sessions on its own stays a question for Catalyst.
- **Refresh sticking:** reproduce first with a Playwright check (mock a refresh that answers "processing", then a dial read that answers "done"). Fix only if the drawer stays on "processing": poll the open dial every 4 s while it is pending or processing, as Home's list already does.
- **CSP:** `Content-Security-Policy-Report-Only` from `app.ts`, built in `lib/csp.ts`. It allows inline styles (Tailwind and Radix set style attributes), Iconify's API hosts, Google Fonts, the Catalyst Web SDK script host, the sign-in frame (same origin) and Google's favicon service. The enforcing header and the `test.fail` flip stay a follow-up once Development shows no violations. A Playwright spec on the production build visits every page and fails on any `securitypolicyviolation` event.

## Out of scope

Enforcing the CSP, narrowing CORS, a CSP report endpoint, and anything on Production.

## Verification

`pnpm test`, `pnpm run typecheck`, the new Playwright specs on the memory store, a production build served by the API server for the CSP and 404 checks. Each new test is run red before its fix and green after.

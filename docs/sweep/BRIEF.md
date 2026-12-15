# Feature sweep brief (shared by every tester)

You are testing **Cove** on its Catalyst **Development** deployment. Cove = React/Vite SPA (`artifacts/cove`) + Express API (`artifacts/api-server`). Live host: https://cove-50048971132.development.catalystappsail.in . You find bugs; you do **not** fix app code.

## What you may write
- `e2e/catalyst-<area>.spec.ts` (Playwright, `@playwright/test`), screenshots in `docs/sweep/shots/<area>/`, and your findings file `docs/sweep/<area>.md`. Nothing else. Do not edit app code, configs, other specs, or the lead's files.
- Do not run any git command that changes anything (no add/commit/push/stash/checkout), no `catalyst` CLI, no deploys. Never touch Production.

## Sessions (already signed in; never sign in yourself)
- `.secrets/state-superadmin.json` = **dwaipayan.g@zohocorp.com**, superadmin, the owner's REAL library. The owner explicitly approved testing as this user.
- `.secrets/state-user.json` = **dwaipayan.g@zohotest.com**, regular user with their own separate library.
- Use them as Playwright `storageState`. Existing specs read env vars `CATALYST_STATE_SUPERADMIN` / `CATALYST_STATE_USER`; set them to the absolute paths when you run. Read `e2e/catalyst-happy-path.spec.ts` and `playwright.catalyst.config.ts` first; follow their pattern.
- Run from the repo root: `CATALYST_STATE_SUPERADMIN=<abs path> CATALYST_STATE_USER=<abs path> npx playwright test -c playwright.catalyst.config.ts e2e/catalyst-<area>.spec.ts --reporter=list`.
- **Never**: sign in, sign out, click any "Sign out", request OTPs, use /sign-in or /recover forms, print or copy cookie values, read other `.secrets` files. Signing out kills the server session for everyone.

## Protect the owner's real data
- Everything you create goes in a throwaway group (and workspace if you need one) named `E2E <area>-<Date.now()>`. Delete it in `afterAll`/`finally` even when a test fails (delete dials, then group, then workspace).
- Never edit, move, reorder, delete, or tag a pre-existing group, dial, setting or token. Settings you toggle must be restored to the exact previous value.
- Never run Import, Restore, "delete everything", or any other account-wide action unless your area text says so and the env var `COVE_ALLOW_ACCOUNT_WIDE=1` is set (default: skip those tests; the lead runs them last and serially).
- Other testers use the same account at the same time. Never assert global counts or ordering; reason only about your own `E2E` objects. Baseline of the 13 pre-existing groups is in `.secrets/baseline-superadmin-groups.json` (names + dial counts); at the end confirm each is unchanged by your run (counts may only differ if another tester's E2E data leaked: say so).
- Be gentle with external sites and the Assistant (QuickML has a daily limit). Use https://example.com, https://www.iana.org, https://httpbin.org style URLs.

## How to work
1. Read the code that backs your area first (routes in `artifacts/api-server/src/routes/*.ts`, pages in `artifacts/cove/src/pages/*.tsx`) so you know what each feature should do. Also read `GLOSSARY.md` and `docs/agents/domain.md` if present.
2. Walk every feature in your area in a real browser (headless Chromium via Playwright), signed in. For each feature: exercise the happy path, one edge case, and an error path.
3. Capture the browser console and failed network requests for each page you visit (`page.on('console')`, `page.on('response')` with status >= 400, `page.on('requestfailed')`). Report each distinct error with URL and status, and explain the cause by reading code.
4. Write a spec that passes for everything that works. For every confirmed bug, write the test asserting the **correct** behaviour and mark it `test.fail(true, 'BUG <area>-<n>: <short title>')` so the suite stays green now and a fixer can flip it later.
5. Findings file `docs/sweep/<area>.md`: one table row per feature: `ID | Feature | Status (PASS/FAIL/BLOCKED/NOTE) | What you did | Expected vs actual | Evidence`. Then a "Bugs" section: for each bug, ID, severity (high/med/low), numbered repro steps, expected vs actual, evidence (screenshot path, console/network errors), suspected file and line (read-only code reading), and whether it is an app bug or a test limitation. Be factual; mark things you could not verify as BLOCKED with the reason.
6. Time box: about 40 minutes. Return a reply under 200 words: counts of pass/fail/blocked, the top bugs, and the file paths you wrote.

Viewports: desktop 1280x800 by default; use 390x844 where your area says mobile.

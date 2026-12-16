# Cove on Catalyst: hosted feature sweep (Development)

Host `https://cove-50048971132.development.catalystappsail.in` · swept 2026-12-14/15 · four testers (speed-dial, find-links, settings-data, access) plus the lead.
Detail, repro steps and screenshots per area: `docs/sweep/*.md`. Specs: `e2e/catalyst-speed-dial.spec.ts`, `catalyst-find-links.spec.ts`, `catalyst-settings-data.spec.ts`, `catalyst-access-sweep.spec.ts`, `catalyst-auth-ui.spec.ts`.

**Status words.** PASS = behaved as designed. FIXED = bug found, fixed in this batch (commit), deployed to Development and re-checked live (the matching test no longer carries `test.fail` and passes). OPEN = bug found, not fixed (reason given). BLOCKED = not exercised (reason given). *unverified* = fixed in code but no live check could prove it.

**Live re-run after the fix deploy (Development, serial, one worker):** the four sweep specs plus the older smoke, roles, happy-path and access specs: **157 passed, 4 skipped, 0 failed** (11.4 min). The two intended expected-failures (no CSP, short host) behaved as expected. The login spec: 4 of 4 passed. Drag and drop (D04) was first run as the regular user, then in the full run. Afterwards the 13 baseline groups had the same names, counts and order, and no `E2E` group, dial, workspace or token was left. Skipped on purpose: accept a collection suggestion, the one real Assistant question (spends a built-in question), and the two account-wide Import / Restore tests (they passed earlier as the regular user, never against the owner's library).

## How it was run (and what was left out)
- Accounts: `dwaipayan.g@zohocorp.com` (superadmin; the owner's real library) for the sweeps, `dwaipayan.g@zohotest.com` (regular user) for isolation and for the account-wide Import/Restore tests. Everything was created in throwaway `E2E <run-id>` groups/workspaces/tokens and deleted; the 13 baseline groups (names, dial counts, relative order) were identical at the end of every area.
- **Live sign-in checks (2026-12-15, after the suite, on the `cove-<zaid>` host that is now `APP_HOST`):** all passed.
  - Password sign-in (fresh context, no saved state): lands on `/home`; `/api/me` is the regular user; the app cookie is `__Host-cove_session` (httpOnly, Secure).
  - Email-OTP sign-in with a real emailed code: the card reads "Check your email", one OTP field, "Sign in using password" left and the resend countdown right; verifying lands on `/home`. Zoho showed no "Trust this browser?" prompt.
  - Sign-out of each of those disposable sessions: back on `/sign-in` in about 4 s, `/api/me` 401, `/home` bounces to sign-in, and the sign-in page does not sign back in after 8 s. Zoho's session cookies are gone too. The saved `.secrets/state-*` sessions were never used for sign-out and stayed valid.
  - Reset through the in-frame "Forgot Password?" with the owner typing the CAPTCHA and the emailed code in the open window: the CAPTCHA step and the real "Password updated" step (title, one terminate card, Continue) looked right; Continue with "terminate" unticked returns to Cove's landing page signed out. The new-password step was typed by the owner, so I did not capture it.
- **Join invite on the new host (2026-12-15):** driving the server's own `inviteCatalystUser` for one address, Catalyst accepted `registerUser` with `redirect_url = https://cove-50048971132.development.catalystappsail.in/sign-in?login=<email>` (or its plain fallback; the call does not say which) and created an unconfirmed App User; that test user was deleted straight away and the project's user count was back to 2. The invitee's mail was not opened, so the link target is still unread.
- **Still not checked live:** the Join mail's actual link (needs the mailbox), the real `/welcome` no-access page (rendered only with a mocked `/api/me`), the reset-code and new-password steps as real screens (previewed earlier by showing Zoho's hidden sections), and a real SmartBrowz hang.
- The guarded account-wide tests (Import run, Restore point create/preview/delete) were run as the **regular user** so the owner's library stays untouched; both passed.

## A. Speed dial (Home, groups, workspaces, save, thumbnails, Inbox)
| Feature | Result |
|---|---|
| Home loads; every group tab; no `/api` errors | PASS (favicon 404s are Google's favicon service for private hosts: cosmetic, see notes) |
| Group create / rename / reorder / lock / share rules / delete | PASS |
| Save a link (dialog, duplicate warning, normalisation, validation) | PASS |
| Duplicates (preview, loose key, merge, bulk skips junk) | PASS |
| Thumbnails: upload, URL source, favicon, bad input refused | PASS |
| Select mode, bulk move, delete + Undo, deferred delete, bulk pin | PASS |
| Inbox: save, file into a group, archive, delete | PASS |
| Workspaces: create, switch, rename, delete keeps groups | PASS (cap of 12 and schedule auto-switch: BLOCKED, would create many workspaces on a shared account) |
| User isolation (regular user vs the superadmin's groups/dials) | PASS |
| **Tile drag-and-drop** did nothing (dial ids are strings, code tested `typeof id === "number"`) | **FIXED** 90fe49f, 21b71f3; verified live (D04: tiles reorder, a tile dropped on a tab moves, group order untouched) |
| **Enrichment queue wedged for minutes after a hung remote browser** (intermittent) | **FIXED** 3dd8c05, 95c9f04 (every remote-browser step has a deadline; a timeout frees the slot; a connection that cannot open a page is dropped, and only that one). The wedge itself is intermittent and was not reproduced, so *unverified* under a real hang |
| **Explicit "capture" picture hit the platform's 408 after ~34 s** | **FIXED** 76c6d6b (20 s limit, then a clear 504; `/refresh` answers "processing" and finishes in the background); live: capture of a real page answered 200 in 5.6 s |
| Group-tab drag reorder with the mouse | BLOCKED (would reorder real groups; API reorder PASS) |

## B. Finding links (Library, Collections, Rediscover, Health, Assistant, Spotlight)
| Feature | Result |
|---|---|
| Library: text, operators (`tag: site: type: group: has:note OR -word`), date phrases, empty state, odd input, facets, sort, four views, paging, error state | PASS |
| Library always sends `sort=recent`, so it never shows best-match first | OPEN (note, by current design; Spotlight ranks by relevance) |
| Collections: suggestions, create/edit/add/remove/delete, empty, unknown id | PASS ("Keep it" on a suggestion: BLOCKED, would create a collection of real links) |
| **Failed collection delete was silent** | **FIXED** acc2b2a; verified live |
| Rediscover: invariants, empty, error | PASS (forgotten / never-opened / returning-fading need old data: BLOCKED) |
| Health: good URL, unresolvable URL, failed start, empty state | PASS ("Check everything" BLOCKED: checks the whole real library) |
| **Toast said "Checking 1 links"** | **FIXED** c95e374 |
| Assistant: 429/502/500/network/409 paths, one real question (answer in ~6 s with citations) | PASS |
| **"New conversation" snapped back to the newest conversation** | **FIXED** e28444d, db9ee0a; verified live |
| **Failed conversation delete was silent** | **FIXED** acc2b2a; verified live |
| Spotlight: Ctrl+K on six routes, keyboard, operators, `/spotlight`, offline fallback | PASS |
| **Edits made while enrichment ran were overwritten (category, kind, tags)** | **FIXED** 0ef8053 and d4ccc95 (the dial is compared as queued, then re-read before the final write); verified live |

## C. Settings and data
| Feature | Result |
|---|---|
| 9 themes x light/dark/auto, custom hue, Increase-contrast, scheduled dark, accent, tile style/pictures, wallpaper, typeface, layout options, real-capture switch, this-device group, focus mode, validation, sections | PASS |
| API tokens: create, Bearer-only call, bad/no token 401, revoke | PASS |
| **Token list showed a doubled ellipsis** | **FIXED** c95e374; verified live |
| Export (API + UI), Import preview, Restore points list | PASS |
| Import run, Restore point create/preview/delete (account-wide, guarded) | PASS as the regular user. Applying a restore point was never done |
| Shared group page `/s/:slug` (links, images, unknown/odd slugs, unshare) | PASS |
| **Unsharing took up to 60 s for someone who had already loaded the page** (`cache-control: public, max-age=60`) | **FIXED** 9c836f0 (`no-cache`; ETag keeps repeat loads cheap); verified live |
| PWA manifest, icons, `sw.js` registration/caches (no `/api` cached), desktop downloads | PASS |
| Workspace-card controls, search-history clearing, tile refresh, AI-key save, Spotlight shortcut recorder | BLOCKED (would change the owner's real data or need the desktop app) |

## D. Access, roles, mobile
| Feature | Result |
|---|---|
| 92 anonymous API method/path combinations, public routes, forged cookie / bad Bearer, Origin check (anonymous and signed in), cron route hides itself | PASS |
| Vault API and UI: superadmin sees it, regular user gets 404 / redirect to Home | PASS |
| Cross-user isolation both ways (get/patch/delete/move/share/bulk/listings/workspaces) | PASS |
| Cookies (`__Host-` session, Secure, HttpOnly, Lax) | PASS |
| `/welcome`: anonymous and activated redirects | PASS; the real no-access panel is BLOCKED (both test accounts are activated), rendered with a mocked `/api/me` and checked at 390 px |
| 390 px on every route | PASS except the two below |
| **`/settings` was 421-425 px wide at 390 px** (Sign out, FAB and bottom nav pushed off-screen) | **FIXED** 136f7be; verified live (no sideways scroll at 390 px) |
| **`/health` overflowed at 390 px when a "Saved twice" set was present** (intermittent) | **FIXED** in code (136f7be); *unverified*: the live test only checks `/health` when a duplicate set exists, so a green run does not prove it |
| Response headers: no `X-Powered-By`, `Referrer-Policy`, `Permissions-Policy` | **FIXED** 548356c; verified live on `/` |
| No Content-Security-Policy | **Report-Only** since fab44a2 (img-src widened in cc14cd9): `app.ts` sends `Content-Security-Policy-Report-Only` with the pages (inline styles, Iconify, Google Fonts, https images, the Catalyst Web SDK host, the desktop tray ports). `e2e/csp-report-only.spec.ts` found one class locally (the tray pings) and one on Development (a link's own favicon from its site, any host); after both fixes it reports **0 violations on Development**: 14 pages as the regular user and as the superadmin, and the signed-out sign-in page with the Catalyst frame and Web SDK. Not covered by that walk: dialogs other than the details drawer, and any page state that needs writes. Still open: send the enforcing header and flip the `test.fail` at `e2e/catalyst-access-sweep.spec.ts:653` once the owner is happy to enforce |
| CORS reflects any Origin with credentials | OPEN (defence in depth): not exploitable today (SameSite=Lax session, Origin check on writes, Bearer is not ambient); the browser extension and desktop app depend on it |
| **The old short host `cove.development.catalystappsail.in` answered 400 for every path** yet was `APP_HOST` | **Resolved 2026-12-15**: the owner deleted that host. `APP_HOST` is now `cove-50048971132.development.catalystappsail.in` (the only Development host), so the Join mail's `redirect_url` defaults to it. The short-host spec block was removed. See `.agents/memory/hosting-urls.md` |
| Not-found pages return HTTP 200 (SPA shell); an unknown collection id offers "Try again" | **FIXED** 23f24a5 / 90678e3: a path the app has no page for answers 404 with the same shell (the list is `lib/spa-routes.ts`, kept in step with `App.tsx` by a test); an unknown collection id says "Collection not found" with no retry. A well-formed `/s/<slug>` that does not exist still answers 200 (the server cannot tell without a lookup) |
| Touch targets of 16-20 px (select checkboxes, switches) | **FIXED** ce1c6cb: a `::after` extends the tap area to about 40 px; the drawn size is unchanged (`e2e/hit-area.spec.ts`) |
| Failed remove-from-collection, token revoke and AI-key delete are silent (same missing `onError` as find-links-1/3) | **FIXED** c51b3ce (`e2e/silent-failures.spec.ts`) |
| A manual "Capture page" that waits for a free slot can answer 504 and then still capture with nobody listening | **FIXED** 135487d: the route aborts its queued capture at the 20 s deadline (`lib/slots.ts`); a capture that already started finishes under its own 18 s deadline and is discarded. Background enrichment still waits for a slot |
| A "Refresh" that runs past 20 s leaves the open drawer showing "processing" until it is reopened (Home re-polls) | **FIXED** 8614aeb: reproduced first (`e2e/drawer-refresh.spec.ts`); the open drawer now re-reads the link every 4 s while it is pending or processing |
| Remote SmartBrowz pages of an abandoned capture may stay open (`disconnect()` does not close them) | **MITIGATED** cbce9fc: the pages we know of are closed (each within 3 s) before `disconnect()`. Still to check with Catalyst: does SmartBrowz reap idle sessions on its own, and what about a page that opens after the connection was dropped? |

## Review of the whole diff
An Opus (high) reviewer read `git diff 1268aea..HEAD`. No blockers. Two important findings, both fixed in 95c9f04 before the deploy: a capture timeout dropped the shared browser connection under a healthy capture, and the theme cache was overwritten with the default theme before settings loaded (a flash on every signed-in load, and a signed-out sign-in page that no longer looked like the user's Cove). Minor items: the blank-frame step now holds for about 2 s instead of flickering, load listeners are removed on cleanup, and a stale version comment was corrected. Its "no `display ... !important` on Zoho-toggled elements" concern was checked against the captured Zoho markup: Zoho hides those elements through a parent or an inline `display` on the captcha container, which the sheet already keys on.

## E. Login screens (lead)
Live: 4 of 4 checks of `e2e/catalyst-auth-ui.spec.ts` passed on Development after the deploy (light, dark, 390 px, `/recover`). See also `docs/catalyst-parity-report.md`: one "Forgot password?" per step, Geist loaded in the frame, the frame's button wears the host `--primary`, dark mode reaches the frame, no dead space under the last control (frame hugs its content), no sideways scroll at 390 px; `/recover` with no address shows no empty "Change" box. Sheet v12 also removes the square-cornered border Zoho draws around the "Include OneAuth" row on the "Password updated" step, so it matches the cards around it.

# Cove on Catalyst: hosted feature sweep (Development)

Host `https://cove-50048971132.development.catalystappsail.in` · swept 2026-12-14/15 · four testers (speed-dial, find-links, settings-data, access) plus the lead.
Detail, repro steps and screenshots per area: `docs/sweep/*.md`. Specs: `e2e/catalyst-speed-dial.spec.ts`, `catalyst-find-links.spec.ts`, `catalyst-settings-data.spec.ts`, `catalyst-access-sweep.spec.ts`, `catalyst-auth-ui.spec.ts`.

**Status words.** PASS = behaved as designed. FIXED = bug found, fixed in this batch (commit), deployed to Development. OPEN = bug found, not fixed (reason given). BLOCKED = not exercised (reason given). FIXED items marked *unverified* are CSS/behaviour fixes no browser has seen yet.

## How it was run (and what was left out)
- Accounts: `dwaipayan.g@zohocorp.com` (superadmin; the owner's real library) for the sweeps, `dwaipayan.g@zohotest.com` (regular user) for isolation and for the account-wide Import/Restore tests. Everything was created in throwaway `E2E <run-id>` groups/workspaces/tokens and deleted; the 13 baseline groups (names, dial counts, relative order) were identical at the end of every area.
- **Skipped for lack of an OTP / human (the owner could not receive OTPs and said to skip them):** the live sign-in with a code, the post-reset sign-in, the in-frame reset past the CAPTCHA (code box, new password and "Password updated" steps were previewed by showing Zoho's own hidden sections in the live frame, not by completing a reset), sign-out of a disposable session, and any password sign-in (Zoho showed its CAPTCHA after repeated automated address lookups; CAPTCHAs are a human check and are never solved programmatically).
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
| **Tile drag-and-drop** did nothing (dial ids are strings, code tested `typeof id === "number"`) | **FIXED** 90fe49f, 21b71f3; *unverified in a browser* |
| **Enrichment queue wedged for minutes after a hung remote browser** (intermittent) | **FIXED** 3dd8c05 (every remote-browser step now has a deadline; a timeout frees the slot and drops the cached connection) |
| **Explicit "capture" picture hit the platform's 408 after ~34 s** | **FIXED** 76c6d6b (20 s limit, then a clear 504; `/refresh` answers "processing" and finishes in the background) |
| Group-tab drag reorder with the mouse | BLOCKED (would reorder real groups; API reorder PASS) |

## B. Finding links (Library, Collections, Rediscover, Health, Assistant, Spotlight)
| Feature | Result |
|---|---|
| Library: text, operators (`tag: site: type: group: has:note OR -word`), date phrases, empty state, odd input, facets, sort, four views, paging, error state | PASS |
| Library always sends `sort=recent`, so it never shows best-match first | OPEN (note, by current design; Spotlight ranks by relevance) |
| Collections: suggestions, create/edit/add/remove/delete, empty, unknown id | PASS ("Keep it" on a suggestion: BLOCKED, would create a collection of real links) |
| **Failed collection delete was silent** | **FIXED** acc2b2a; *unverified* |
| Rediscover: invariants, empty, error | PASS (forgotten / never-opened / returning-fading need old data: BLOCKED) |
| Health: good URL, unresolvable URL, failed start, empty state | PASS ("Check everything" BLOCKED: checks the whole real library) |
| **Toast said "Checking 1 links"** | **FIXED** c95e374 |
| Assistant: 429/502/500/network/409 paths, one real question (answer in ~6 s with citations) | PASS |
| **"New conversation" snapped back to the newest conversation** | **FIXED** e28444d, db9ee0a; *unverified* |
| **Failed conversation delete was silent** | **FIXED** acc2b2a; *unverified* |
| Spotlight: Ctrl+K on six routes, keyboard, operators, `/spotlight`, offline fallback | PASS |
| **Edits made while enrichment ran were overwritten (category, kind, tags)** | **FIXED** 0ef8053 and d4ccc95 (the dial is compared as queued, then re-read before the final write) |

## C. Settings and data
| Feature | Result |
|---|---|
| 9 themes x light/dark/auto, custom hue, Increase-contrast, scheduled dark, accent, tile style/pictures, wallpaper, typeface, layout options, real-capture switch, this-device group, focus mode, validation, sections | PASS |
| API tokens: create, Bearer-only call, bad/no token 401, revoke | PASS |
| **Token list showed a doubled ellipsis** | **FIXED** c95e374 |
| Export (API + UI), Import preview, Restore points list | PASS |
| Import run, Restore point create/preview/delete (account-wide, guarded) | PASS as the regular user. Applying a restore point was never done |
| Shared group page `/s/:slug` (links, images, unknown/odd slugs, unshare) | PASS |
| **Unsharing took up to 60 s for someone who had already loaded the page** (`cache-control: public, max-age=60`) | **FIXED** 9c836f0 (`no-cache`; ETag keeps repeat loads cheap) |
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
| **`/settings` was 421-425 px wide at 390 px** (Sign out, FAB and bottom nav pushed off-screen) | **FIXED** 136f7be; *unverified*; a long server-URL button in the extension section may overflow too: check at 390 px |
| **`/health` overflowed at 390 px when a "Saved twice" set was present** (intermittent) | **FIXED** 136f7be; *unverified, not reproduced* |
| Response headers: no `X-Powered-By`, `Referrer-Policy`, `Permissions-Policy` | **FIXED** 548356c |
| No Content-Security-Policy | OPEN (low): needs its own design (inline styles, Iconify, the Catalyst frame, SmartBrowz images); ship Report-Only first |
| CORS reflects any Origin with credentials | OPEN (defence in depth): not exploitable today (SameSite=Lax session, Origin check on writes, Bearer is not ambient); the browser extension and desktop app depend on it |
| **Short host `cove.development.catalystappsail.in` answers 400 for every path** yet is `APP_HOST`; the Join mail's `redirect_url` is built from it | **OPEN, needs the owner**: platform routing, not app code. Either attach the short host to this AppSail, or set `APP_INVITE_REDIRECT_URL` to the working host after confirming Catalyst accepts it (Join cannot be tested without sending real mail). See `.agents/memory/hosting-urls.md` |
| Not-found pages return HTTP 200 (SPA shell); an unknown collection id offers "Try again" | OPEN (low) |
| Touch targets of 16-20 px (select checkboxes, switches) | OPEN (low, a11y) |

## E. Login screens (lead)
See `docs/catalyst-parity-report.md` and `e2e/catalyst-auth-ui.spec.ts`: one "Forgot password?" per step, Geist loaded in the frame, the frame's button wears the host `--primary`, dark mode reaches the frame, no dead space under the last control (frame hugs its content), no sideways scroll at 390 px; `/recover` with no address shows no empty "Change" box.

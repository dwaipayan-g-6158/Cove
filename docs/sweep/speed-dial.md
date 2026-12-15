# Sweep area A: speed-dial

Tester: speed-dial agent. Target: Dev AppSail (https://cove-50048971132.development.catalystappsail.in). Session: superadmin (state-superadmin.json), cross-checked with the zohotest session.
Spec: `e2e/catalyst-speed-dial.spec.ts` (16 tests). Run with `channel: "chrome"` because the Playwright headless-shell build the config expects (chromium_headless_shell-1255) is not installed on this machine; installed Chrome is used instead (set inside the spec, config untouched).
Shots: `docs/sweep/shots/speed-dial/`. All E2E objects are named `E2E speed-dial-<ts>*` and are deleted in afterAll (dials, then groups, then workspaces; active workspace and realPageCapture restored).

## Feature table

| ID | Feature | Status | What I did | Expected vs actual | Evidence |
|---|---|---|---|---|---|
| S01 | Home loads, console/network noise | PASS (noise explained) | Opened /home, visited every group tab, captured responses >= 400 and requestfailed | No /api errors. Only favicon failures, see "Console noise" below | s01-home.png |
| G01 | Group create (UI), rename (UI, context menu), API validation | PASS | New group via + Group, rename via right-click, empty name -> 400, unknown id -> 404 | as expected | g01-groups.png |
| G02 | Group reorder, lock/unlock, share rules | PASS | Swapped my 2 groups via /groups/reorder; password < 4 chars -> 400; locked group hides dials without token, wrong pw 401, right pw token reveals; locked group cannot be shared; share on/off; remove lock | as expected | spec |
| G03 | Group delete | PASS (via cleanup) | afterAll delete of every E2E group, cascade removes dials; UI "Delete group" confirm not driven | - | spec afterAll |
| D01 | Save a link (UI dialog) | PASS | Typed example.com, preview filled the title, saved, tile appeared; reopened with same URL and the duplicate warning showed | as expected | d01-add-dialog.png, d01-duplicate-warning.png |
| D01b | Enrichment of a fresh link completes | NOTE (intermittent FAIL) | Create via API, poll up to 60 s | When healthy: done in about 3 s, category "Reference", screenshot picture. When wedged: stays pending/processing for minutes. See BUG speed-dial-1 | spec log lines |
| D02 | POST /api/dials validation and normalisation | PASS | bad URL 400, unknown group 404, missing url 400, scheme-less URL normalised, typed title kept (titleLocked), notes trimmed | as expected | spec |
| D03 | Duplicates | PASS | /dials/preview gives duplicateOf; loose key (www, http, utm_source, trailing slash) groups two dials; merge keeps one and deletes the other; merge unknown keep id 404; /dials/bulk skips duplicates and junk with reasons | as expected | spec |
| D05 | Enrichment fields: description, tags | NOTE | Only example.com, iana.org, httpbin.org used (gentle). description null and tags [] on all three; those pages have no meta description or keywords. Could not exercise a content-rich page | Not verified for rich pages | spec log |
| T01 | Stratus/storage thumbnails | PASS | Uploaded a generated PNG, got /api/thumbnails/<uuid>.png, served 200 image/png with identical byte length, rendered on the Home tile from the same origin (naturalWidth 48); URL source (httpbin image) 200; favicon source clears; bad data URL / non-image / ftp / 127.0.0.1 -> 400 | as expected. Anonymous GET of the thumbnail returns 200 (public capability URL, NOTE) | t01-uploaded-thumb.png |
| T02a | SmartBrowz explicit capture (POST /dials/:id/thumbnail source=capture) | FAIL | One call after the dial had been created | 408 AppSail "EXECUTION_TIME_EXCEEDED" after about 34 s. Reproduced 3 times. See BUG speed-dial-2 | spec (test.fail) |
| T02b | realPageCapture setting | PASS | Toggled, read back, created a dial, bulk refresh_thumbnail returns a jobId, restored to the previous value in finally and afterAll | as expected. Could not confirm the screenshot result because enrichment was wedged at that moment (BLOCKED) | spec |
| S02 | Select mode, bulk move, delete + Undo, deferred delete, pagehide flush, bulk pin | PASS | Select 2 tiles, Move dialog to my other group; delete then Undo (still exists after the 8 s window); delete without undo (200 until window ends, then 404); context-menu delete then navigate away flushes the delete; bulk pin counts only owned ids | as expected | s02-selected.png |
| D04 | Drag and drop of tiles (reorder, drop on group tab) | FAIL | Mouse drag and keyboard drag of a tile onto another tile and onto a tab | Nothing is saved. See BUG speed-dial-3 | d04-mid-drag.png, d04-after-*.png |
| D04b | Group tab drag reorder | BLOCKED | Not driven with the mouse (would reorder pre-existing groups). API reorder covered in G02 | - | - |
| I01 | Inbox | PASS | API save with inbox:true (not in any group), rows listed; filed into my group via the picker (not the default button, which targets the real Home); Archive; Delete with the undo window | as expected | i01-inbox.png |
| W01 | Workspaces | PASS | Create (becomes active), group lands in it, switch back through the UI switcher, rename, unknown id 404, delete a workspace whose group has a link: the group survives and moves to another workspace. Active workspace restored | as expected | w01-switcher.png |
| W02 | Workspace limits and schedule | BLOCKED | 12-workspace cap, "keep at least one", schedule auto-switch, settings rename UI not exercised (would create many workspaces / alter the shared account) | - | - |
| X01 | zohotest isolation | PASS | zohotest session cannot list, search, read, patch, delete, bulk-delete, move, thumbnail-edit or add into my E2E groups/dials (404 / affected 0); duplicates list has no E2E | as expected | spec |
| Z01 | Pre-existing groups unchanged | PASS | 13 baseline groups: names, dial counts and relative order unchanged | Absolute position numbers can be renumbered by a reorder call (FULL STACK APP ZONE 13 -> 12 in one run, order unchanged) | spec |

## Console noise on Home (explained)

Every failing URL is an `<img>` for a dial's favicon. Nothing else fails (no /api/* errors, verified in S01 across all groups; the count varies 42-46 depending on which groups have loaded).

1. **About 45 x 404 from `t0..t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=http://<host>&size=128`.**
   - Requested by: `faviconFallback()` in `artifacts/api-server/src/lib/enrich.ts:72` stores `https://www.google.com/s2/favicons?domain=<host>&sz=128` as the dial's `faviconUrl` (used at enrich.ts:147,150 and in routes/dials.ts POST /dials and /dials/bulk). The web app renders it with `<img src>` in `Favicon` (components/common.tsx:226) and `Logo` (common.tsx:149-155, DialFace) and Google answers 301 -> gstatic faviconV2.
   - Why it fails: Google returns 404 for hosts it has no icon for. All of the hosts are internal or unresolvable from the public internet (the owner's intranet, demo and test hosts, localhost, private IPs, and the short Cove host that answers 400). They are not listed here because this repository is public.
   - Impact: cosmetic only. `onError` in Favicon/Logo switches to the letter/coloured fallback. The browser still logs one error per image.
   - Fix idea (not applied): stop storing the Google URL for private/IP/localhost hosts, or proxy and cache favicons server-side so a miss never reaches the browser.
2. **`net::ERR_BLOCKED_BY_RESPONSE.NotSameOrigin` for the apple-touch-icon of two third-party sites** (one of the owner's groups).
   - Requested by: the dial's `faviconUrl`, taken from the page's `<link rel="apple-touch-icon">` by `parseMeta()` (api-server/src/lib/fetchPage.ts:145-150), rendered by the same `<img>` components.
   - Why it fails: both hosts send `Cross-Origin-Resource-Policy: same-origin`, so the browser refuses to load them into another origin's page. The server can fetch them; the browser cannot embed them.
   - Impact: cosmetic, falls back to the letter tile.
3. **`net::ERR_BLOCKED_BY_ORB` for one third-party favicon** (another of the owner's groups). Opaque Response Blocking: the URL answered with something the browser did not accept as an image for a cross-origin no-cors request (a HEAD from curl returned image/vnd.microsoft.icon, so the browser got a different body, likely HTML or a challenge). Same code path, same cosmetic effect.
4. The earlier note of "about 10 404s" is the subset visible on the first group(s); each group tab you open adds its own misses. The `NotSameOrigin` block only appears once that group has been opened.
5. Test-only noise: "Service Worker registration blocked by Playwright" and "Service worker registration failed TypeError: Cannot read properties of undefined (reading 'waiting')" (main.tsx:63) come from the config's `serviceWorkers: "block"`; they do not appear in a normal browser.

## Bugs

### BUG speed-dial-1 (high, intermittent): enrichment queue and thumbnail jobs wedge for minutes after a SmartBrowz hang
Repro: create a link with POST /api/dials (or the Save dialog) while the remote browser is unhealthy, e.g. a few minutes after any hung capture.
Expected: enrichmentStatus becomes done/failed within seconds (it did, about 3 s, when healthy).
Actual (seen in 5 of 9 runs): dial stays `pending` for 100 s+, then `processing` for 4+ minutes; POST /api/dials/:id/refresh returns 408 "AppSail Execution Time Exceeded" after about 34 s; bulk `refresh_thumbnail` / `re_enrich` jobs sit at `queued 0/1` for 50 s+; counts showed exactly 4 dials in `processing` (= enrichRunner concurrency). /dials/preview and health checks keep working (200 in 0.2-0.7 s), so plain page fetching is fine. It recovered by itself several minutes later (no deploy by me).
Suspected cause (code reading, no server logs): `getBrowser()` in api-server/src/lib/thumbnails.ts:160-188 caches the `puppeteer.connect({ browserWSEndpoint })` promise with no timeout, and `browser.newPage()` (thumbnails.ts:319) has none either; `acquire()` (thumbnails.ts:190) holds at most 2 shot slots and `createRunner(4)` (enrich.ts:69, jobs.ts:38) holds 4 enrichment slots, so a few hung screenshots starve every later enrichment. App bug (robustness), not a test limitation.
Evidence: spec console lines "D01b enriched {"status":"processing"...}" and "D02 httpbin enriched {"st":"pending"...}", "T02b realPageCapture=true -> status=processing". Test D01b records an annotation instead of failing because the wedge is intermittent (about 6 of 11 runs stalled).

### BUG speed-dial-2 (med): explicit "capture" picture times out at the AppSail limit
Repro: POST /api/dials/<id>/thumbnail {"source":"capture"} on a fresh dial for https://example.com (UI: "Edit details & picture" -> capture).
Expected: 200 with thumbnailSource "screenshot".
Actual: 408 `{"status":"failure","data":{"message":"AppSail Execution Time Exceeded","error_code":"EXECUTION_TIME_EXCEEDED"}}` after about 34 s; reproduced 3 times, including a moment when background enrichment of another dial produced a screenshot in 3 s. The call runs the screenshot inline in the request (routes/dials.ts, "capture" case), so a slow or hung browser turns into a 408 and likely feeds BUG-1.
Suspected: same as BUG-1 plus no per-request deadline shorter than the platform limit. Test: T02a (`test.fail`).

### BUG speed-dial-3 (high): drag and drop of tiles does nothing
Repro: Home, any group with 2+ links, drag a tile onto another tile (reorder) or onto another group tab (move).
Expected: new order persisted (/api/dials/reorder) or the dial moved to that group with an Undo toast.
Actual: nothing is saved, no toast. dnd-kit's live region shows the drag starts but is always "over" a group tab (`g-<id>`), never over a tile; mouse and keyboard both fail. Probe logged: "Draggable item <dial id> was moved over droppable area g-<group id>".
Cause (code): dial ids are strings (Data Store ROWIDs), but pages/home.tsx tests `typeof ... .id === "number"` to tell tiles from group tabs: line 50 (`tileOver`), 484 and 489 (collision detection), 493 (onDragStart), 496 (onDragEnd). Every tile drag is therefore handled as a group-tab drag: the collision step only considers tabs and onDragEnd calls `onGroupDragEnd`, which does `arrayMove(groups, indexOf(<dial id>) = -1, k)`. That array move shifts the last group in the strip to the drop target and PUTs /api/groups/reorder, so a failed tile drag can also silently renumber or reorder groups. I saw a one-step shift in the stored position of a pre-existing group during my probes (relative order was intact at the end; I did not prove this chain end to end, so treat the group-order side effect as suspected).
Test: D04 (`test.fail`). App bug.

### Notes (not bugs, or low)
- **Workspace create is account-global**: POST /api/workspaces makes the new workspace active for the whole account, and POST /api/groups then lands in the active workspace. Another session working at the same time would get its new groups in the wrong workspace during that window. Low, by design; I kept that window to about 5 s and restored the active workspace.
- **Group reorder renumbers every group** in the active workspace (positions rewritten 0..n); order is preserved. Z01 therefore compares relative order only.
- **Thumbnail URLs are public** (GET /api/thumbnails/<uuid>.<ext> returns 200 with no session, cache-control immutable); the uuid is the only protection. Low.
- **aria-disabled="true"** is exposed on tile buttons while Select mode is on (dnd-kit disabled), although they are clickable. Playwright (and some screen readers) treat them as disabled; the spec clicks with force. Low a11y.
- **Move dialog** option list is taller than an 800 px viewport; options cannot be clicked without scrolling (typeahead works). Low.
- **Inbox "Move to <first group>"** targets `groups[0]` of the active workspace, i.e. the real Home group; my tests used the picker. By design.
- Not covered: the Duplicates panel UI (only API), share page rendering, group delete via the confirm dialog, Collections, content-rich pages for tags/description/og:image.

## Counts
Final run: 16 tests, 16 green = 14 PASS + 2 expected failures (D04 -> BUG 3, T02a -> BUG 2). D01b passes but carries an annotation when BUG 1 hits (it did in the last run). BLOCKED: W02, D04b.

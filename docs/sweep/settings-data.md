# Area C: settings-data (Settings, tokens, export/import/restore, shared page, PWA, desktop downloads)

Spec: `e2e/catalyst-settings-data.spec.ts` (36 tests; last full run with the brief's command, default retries: 34 passed, of which 2 are `test.fail` expected failures for confirmed bugs, and 2 guarded by `COVE_ALLOW_ACCOUNT_WIDE` skipped). Both `test.fail` tests were also run with the marker off (`SD_UNMARK=1`) and fail exactly at the bug assertion, not in setup..
Run as dwaipayan.g@zohocorp.com (superadmin). Evidence: `docs/sweep/shots/settings-data/*.png`, console/network log `docs/sweep/shots/settings-data/console-network.json`.
Every settings test snapshots the prefs, restores them in `finally` and asserts GET /api/settings equals the original. Throwaway group `E2E settings-data-<ts>` (2 dials) is deleted in afterAll. Pre-existing 13 groups unchanged (names and counts match baseline).

## Test environment notes
- Playwright 1.65.1 wanted chromium-headless-shell 1255, which was not installed; I ran `npx playwright install chromium` (user cache only, no repo change).
- Playwright applies `test.use({storageState})` to every context, including `playwright.request.newContext()` and `browser.newContext()`. "Anonymous" contexts must pass `storageState: {cookies: [], origins: []}` explicitly; the spec does (my first version silently sent cookies, which made anonymous checks look like 200s).
- Config blocks service workers: the app logs "Service worker registration failed TypeError: Cannot read properties of undefined (reading 'waiting')" on every page in the suite. That is an artifact of the block (`register()` resolves undefined; `main.tsx` line ~50 dereferences `reg.waiting` without a guard). A real registration (separate test, workers allowed) works.
- Encoded slashes (`/api/share/..%2Fetc`, `/api/desktop/downloads/..%2Fx`) get an HTML "400 Bad Request" from the Catalyst gateway before Express; not an app issue (NOTE).

## Results

| ID | Feature | Status | What I did | Expected vs actual | Evidence |
|---|---|---|---|---|---|
| C1 | Themes: lagoon, paper, graphite, bloom, aurora, sakura, grove, contrast, custom | PASS | For each theme, via UI: theme click, then light, dark, auto (OS light/dark emulated); compared `data-theme`, `.dark`, `--background --primary --card --foreground --tile-radius --app-font-hero` on `<html>` with `themeCssVars()` | All match; each theme survives reload and a brand-new context (light OS) | theme-<id>-dark.png, theme-<id>-newcontext-light.png |
| C2 | Custom theme hue seed | PASS | Clicked hues 18, 145, 340 | themeSeed saved and palette equals `getTheme('custom', hue)` | - |
| C3 | Increase-contrast (OS) and "Respect Increase contrast" | PASS | emulateMedia contrast:more | Forces High Contrast with notice; switch off returns chosen theme | auto-contrast-forced.png |
| C4 | Scheduled dark window, match-icon | PASS | schedule on, 00:00 to 23:59 | Dark despite light OS; times saved; matchIcon saved | - |
| C5 | Accent, tile pictures (3), tile style (6), wallpaper presets and Plain, wallpaper strength, typeface | PASS | UI clicks, GET /api/settings after each | All persisted; accent changes `--primary`, font sets `--app-font-sans` | appearance-other.png |
| C6 | Layout: columns, density, tile size, sort, compact picker, show titles, new tab | PASS | UI clicks and slider keys; reload shows stored column value; on Home checked `--cols`, hidden titles, compact picker removes group tabs | As expected | layout-settings.png, home-no-titles.png, home-compact-picker.png |
| C7 | Real page capture switch | PASS | Toggled (server reports capture available) | Round-trips | - |
| C8 | This device (hide group) | PASS | Toggled my group; localStorage updated; Home hides tab; server groups unchanged | As expected (local only) | - |
| C9 | Focus mode (enable, category, custom site, schedule day) | PASS | UI; custom site appears in /api/focus/blocklist | As expected | focus-section.png |
| C10 | Settings validation | PASS | 7 bad PATCH bodies (timezone, columns 99, themeId, themeMode, tileSize, opacity 5, darkStart 25:99) | All 400, settings unchanged. Not exercised: saving an AI key (would overwrite) and the Spotlight shortcut recorder (desktop only, no key press simulated); AI "test" endpoint without a key answers ok:false gracefully | - |
| C11 | Settings page sections, workspaces list (read only), account block | PASS | Sidebar links scroll to every section; workspace card count equals API | I did not click Sign out, Reset password or any workspace control | settings-account.png |
| C12 | API token: create, Bearer-only call, revoke | PASS | Created `E2E settings-data-token-<ts>` in UI; cookie-less GET /api/dials with only the Bearer header; bad token; no header; revoked via UI; repeated call; second DELETE | Valid: 200. Wrong token: 401. No header: 401. After revoke: 401. Token absent from list. Second delete 404. List never contains the secret. Secret never logged or screenshotted | tokens-created.png (secret dismissed first) |
| C13 | Token prefix display | FAIL | see BUG settings-data-1 | | |
| C14 | Token name empty | PASS | POST /api/tokens {name:""} | 400 | - |
| C15 | Export (API) | PASS | GET /api/export | 200, attachment `cove-export-YYYY-MM-DD.json`, format "cove" v1 with settings, workspaces, groups, dials, collections; contains my group and both dials; no passwordHash, shareSlug, token or AI key material; anonymous 401 | - |
| C16 | Export (UI) | PASS | Import and export page, Export my library | Downloads `cove-export-<date>.json` with E2E group | export-ui.png |
| C17 | Import preview | PASS | /api/import/preview with a one-group Cove file, empty body, garbage, empty HTML, duplicate URL | Preview reports format Cove, 1 group, 1 dial, 0 duplicates; bad inputs 400; duplicate counted; no group created | - |
| C18 | Import run | BLOCKED (guarded) | Test written; skipped unless `COVE_ALLOW_ACCOUNT_WIDE=1`. It uploads a 1-link file, asserts +1 group, +1 dial, every existing dial unchanged, re-import skips the duplicate, then deletes its dial, group and the pre_import restore points | The guarded test itself has not been executed | - |
| C19 | Restore points list | PASS | GET /api/restore-points (read only) | Array, newest first, counts numeric, restore page renders | restore-page.png |
| C20 | Restore points create/preview/delete | BLOCKED (guarded) | Test written; creates its own point, previews, deletes. No test applies a restore | Not executed | - |
| C21 | Shared group page | PASS | Shared my group, opened /s/<slug> in a truly anonymous context | Title, "2 links", tiles; links href, target _blank, rel noopener; click opens example.com/iana.org; all images decode; unknown, over-long and dotted slugs 404; unshared: API 404 and page says "This shared group isn't available"; re-share reuses the same slug | shared-page.png, shared-page-unshared.png |
| C22 | Shared page pictures | NOTE | Last run: my 2 API-created dials reached `enrichmentStatus: done`, thumbnailSource "screenshot", but the anonymous page shows generated SVG tiles plus favicons, and made no /api/thumbnails request (an earlier run, 20 to 45 s after creation, still showed "pending"). Cause by code: `Thumb` uses the viewer's thumbStyle, default "minimal", so anonymous visitors see stored pictures only for uploaded/custom ones. Likely by design. Separately verified `/api/thumbnails/<key>` of an existing dial is public, 200, image/*, and a made-up key is 404 | Pictures on shared page are not exercised by default style | console-network.json (kinds "enrichment", "images") |
| C23 | Unshare takes effect for a visitor who just loaded the page | FAIL | see BUG settings-data-2 | | |
| C24 | PWA manifest | PASS | /manifest.webmanifest | 200, application/manifest+json or json, name, short_name, start_url inside scope, standalone, theme and background colour, icons any and maskable, shortcuts resolve | - |
| C25 | PWA icons, apple-touch-icon, favicon | PASS | Fetched each | All 200 image/png with the exact declared pixel size (192, 512, 512 maskable); apple-touch-icon 180x180; favicon.svg image/svg+xml; index.html links manifest and apple-touch-icon | - |
| C26 | sw.js | PASS | File and real registration (service workers allowed in one anonymous context) | 200 JavaScript, `cache-control: no-cache`; registers with scope "/"; cache "cove-v3" exists; no /api entry is ever cached | - |
| C27 | Desktop downloads | PASS | /api/desktop/downloads; Settings Windows and macOS buttons; HEAD each link (no redirect), then ranged GET on the redirect target; releases page; extension zip | API lists .exe and .dmg (GitHub release desktop-v1.2.0, no local installers). Both buttons link to GitHub release assets: 302 then 200/206. Releases and extension links 200. Unlisted names 404. No GitHub 403 seen (the fallback path from the tag works) | desktop-downloads.png |
| C29 | Controls NOT exercised | BLOCKED | Workspaces card controls (rename, icon, colour, auto schedule, delete, New workspace); Spotlight shortcut recorder and tray connect/disconnect (desktop only); Search section (clear history, unblock domain; would erase the owner's real history); Refresh tiles buttons (rewrites every tile picture); AI key save/remove (would overwrite real key state; only the key-less /ai-key/test was called); wallpaper image-URL input; timezone has no UI control (API validation only); Sign out and Reset password (forbidden) | Left out to protect the owner's real data; workspaces could be tested with a throwaway `E2E` workspace | - |
| C30 | Leftovers sweep | PASS | Last run: GET /api/tokens has no E2E token, /api/groups?all=true has no other `E2E settings-data*` group, no E2E restore point, and GET /api/settings equals the pre-test snapshot (themeMode light, opacity 0.7, columns 6, focus off, ...) | Two earlier runs aborted mid-test (before tokens were revoked); nothing was left behind | console-network.json ("settings-final") |
| C28 | Protect owner data | PASS | Compared 13 baseline groups at the end | No differences | - |

## Import behaviour (read from `artifacts/api-server/src/routes/restore.ts`)
Import is a merge, not a replace. POST /api/import: (1) always writes a "pre_import" restore point first; (2) groups are matched by name, case-insensitive, within the active workspace only, and new dials are appended to the existing group (position after the last); unmatched names create new groups; (3) with skipDuplicates (default true) a dial whose canonical URL already exists anywhere in the account (all workspaces) is skipped, otherwise created; nothing existing is edited or deleted; (4) Cove-format files also create new collections (no merge with same-name collections, so re-importing duplicates collections whose links are not all skipped) and the `settings` and `workspaces` in the file are parsed but ignored; (5) enqueues background enrichment/health jobs for created dials. Preview is read only.

## Bugs

### settings-data-1 (low): token list shows a doubled ellipsis
1. Settings, Browser extension and desktop, create any token.
2. The row shows `cove_XXXX……  · used never`.
Expected one ellipsis. Cause: `artifacts/api-server/src/routes/settings.ts` stores `prefix: secret.slice(0, 9) + "…"` and `artifacts/cove/src/pages/settings.tsx` (token row, ~line 432) renders `{t.prefix}…`. App bug, cosmetic. Test: "token list shows the prefix with a single ellipsis" (`test.fail`).

### settings-data-2 (low to medium, privacy): unsharing is not immediate for a visitor who already loaded the page
1. Share a group, open /s/<slug> in a browser.
2. Owner turns sharing off.
3. Reload /s/<slug> in the same browser within 60 s: the group is still shown.
Expected "This shared group isn't available". Cause (observed: the 200 response carries `cache-control: public, max-age=60`, recorded in console-network.json as "share-200-cache-control"; the 404 carries none): `public.ts` GET /share/:slug sets it, so the browser (and any shared cache) serves the old JSON. A fresh visitor gets 404 at once (no gateway caching observed), so exposure is bounded to 60 s per prior visitor. App bug. Fix idea: `no-cache` or `max-age=0, must-revalidate`. Test: "shared group: the unshared page is unavailable even in a browser that loaded it a moment ago" (`test.fail`).

## Other notes (not bugs)
- Third-party favicon requests (`t0-t3.gstatic.com/faviconV2` for a few third-party hosts) return 404 and log console errors on Home and the shared page; the UI falls back to a generated icon. Benign noise.
- `ERR_ABORTED` on /api/link-health and /api/dials when navigating away mid-load; benign.
- Anonymous probes inside the PWA test log 401 on `/api/me` and `/api/health` (expected: signed-out; `/api/health` is not the public health path).
- The suite flips account-wide settings (compact picker, hidden titles, sort, themes) for a few seconds each; run it alone, not concurrently with other testers' Home tests.
- Dials created through the API stay "pending" enrichment for 45 s+ (see C22); worth a look by the speed-dial tester.
- Guarded tests C18 and C20 should be run by the lead with `COVE_ALLOW_ACCOUNT_WIDE=1`.

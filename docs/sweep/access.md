# Sweep: access (non-sign-in half)

Spec: `e2e/catalyst-access-sweep.spec.ts` (33 tests; 3 are `test.fail` for access-2, -3, -4; the suite is green: a full run plus targeted re-runs of the parts I then fixed). Shots: `docs/sweep/shots/access/`. Host tested: https://cove-50048971132.development.catalystappsail.in (Development). No sign-in/out was done; bounce routes were requested only with no storageState and only with harmless probe paths (never `/accounts/p/<zaid>/logout`).

Totals: PASS 19, FAIL 2 (A20 /settings overflow, A27 short host), BLOCKED 1 (A16 real /welcome no-access page), NOTE 7 (incl. A21 intermittent /health overflow, A24 headers). Bugs: access-2, -3, -4, -5 (access-1 withdrawn).

## Findings table

| ID | Feature | Status | What I did | Expected vs actual | Evidence |
|---|---|---|---|---|---|
| A1 | Anonymous API, protected routes | PASS | 92 method+path combos across every router in `artifacts/api-server/src/routes` (list below), no cookie | 401 everywhere, actual 401 everywhere (incl. unknown `/api/zzz`, `/api/invites`) | spec test 2 |
| A2 | Anonymous API, public routes | PASS | GET healthz, desktop/downloads(+name), share/:slug, thumbnails/:key, auth/catalyst-status; POST auth/join (empty body, no mail sent), auth/logout | 200/404/400/204 as designed | spec test 1 |
| A3 | Bad Bearer token / forged session cookie | PASS | `Bearer cove_000..`, `__Host-cove_session=junk`, also on /api/vault | 401 | spec test 3 |
| A4 | Origin check, anonymous | PASS | POST /api/groups with Origin foreign, `null`, lookalike `<host>.evil.example`, own host, alt host | 403,403,403,401,401 (401 = passed the Origin check, stopped by auth) | spec |
| A5 | Origin check, signed in | PASS | superadmin POST/PATCH/DELETE with foreign Origin vs own Origin | foreign: 403 and no group created; own: 201; no Origin header: accepted (by design, non-browser clients) | spec |
| A6 | /api/internal/health-sweep | PASS | no key, wrong key, empty key, GET, other /internal path, foreign Origin + wrong key, and with a signed-in user session | POST 404 in all key cases (route hides itself), GET 401, user session does not unlock | spec |
| A7 | Vault API | PASS | superadmin GET overview/users/users/:id/bookmarks/audit = 200; zohotest same 5 + POST/PATCH/PUT/DELETE on 3 paths | zohotest 404 on all, body `{"error":"Not found"}`, no data; anonymous 401 | spec |
| A8 | Vault UI | PASS | superadmin opens /vault, /vault/bookmarks, /vault/audit, /vault/users/:id; zohotest opens the same 4 URLs | superadmin sees pages and the menu entry; zohotest is client-redirected to /home on all 4 and has no Vault menu item | shots vault-* |
| A9 | Isolation: zohotest on superadmin's throwaway group+dial | PASS | GET/PATCH/DELETE dial, visit, refresh, thumbnail; PATCH/DELETE group, password, unlock, share; POST dial into foreign group; reorder with foreign group; bulk-action delete/move | all 404; bulk-action silently skips foreign ids (200 `affected:0`); moving own dial into the foreign group 404; foreign data unchanged | spec |
| A10 | Isolation: superadmin on zohotest's group/dial/workspace | PASS | same set plus PATCH/activate/DELETE workspace | all 404, no admin bypass, superadmin's active workspace unchanged | spec |
| A11 | Isolation: listings | PASS | zohotest GET /dials, /dials?groupId=<foreign>, /groups, /search, /search/index, /export, /library/activity, /workspaces | foreign objects never appear; `?groupId=<foreign>` returns `{items:[],total:0}` (200, not 404) | spec |
| A12 | Share endpoint | PASS | anonymous /api/share/<unshared group id and dial id> | 404 | spec |
| A13 | Bounce routes, anonymous | NOTE | GET + browser visit of /__catalyst/probe-access-sweep and /accounts/probe-access-sweep | /__catalyst/* = 404 gateway JSON `INVALID_URL_PATTERN`; /accounts/* = 307 to itself then gateway "Page not found". SPA bounce component never renders for unknown paths, fine | shots bounce-* |
| A14 | /welcome anonymous | PASS | open with no session | redirect to /sign-in | spec |
| A15 | /welcome activated user | PASS | zohotest opens /welcome | redirect to /home | spec |
| A16 | /welcome no-access panel | BLOCKED | both sessions are activated, so the real panel cannot be reached. I mocked only the GET /api/me response (activated:false) to render it | panel renders on desktop and 390px, no overflow, copy "You don't have access yet / @zohocorp.com", Sign out visible (not clicked); /library then bounces to /welcome. Real server-side path (403 from requireActive) not exercised | shots welcome-no-access-* |
| A17 | Not-found page | PASS / NOTE | signed in /definitely-not-a-page, desktop and 390px; anonymous | "Nothing moored here" + working "Back to Cove" link, no overflow. HTTP status is 200 (SPA shell) so crawlers/monitors see no 404. Anonymous goes to /sign-in | shots notfound-* |
| A18 | Unknown id pages | NOTE | /collections/999999999999 | shows the generic error "The tide went out - This collection may have been deleted" with a "Try again" button (retrying can never work for a 404); /s/not-a-slug shows "This shared group isn't available"; /library/x/y shows the 404 page | shots deep-* |
| A19 | Mobile 390x844, routes | PASS | both users, /home /inbox /library /collections /rediscover /health /assistant /import /restore (+ superadmin /vault /vault/bookmarks /vault/audit) | scrollWidth == clientWidth, bottom nav and FAB inside the viewport, no console/network errors | shots mobile-* |
| A20 | Mobile /settings | FAIL | both users | page is 421-425px wide: BUG access-4 | shots mobile-*-_settings.png |
| A21 | Mobile /health | NOTE | superadmin, intermittent | BUG access-5 (data dependent) | see below |
| A22 | Mobile nav | PASS | bottom bar links (Home, Inbox, Library, Collections) navigate; More sheet shows Rediscover, Health, Assistant, Import & export, Restore points (+ account menu) inside the viewport; FAB sits above the nav | ok | shot mobile-more-sheet.png |
| A23 | Mobile touch targets | NOTE | measured in overflowReport | 16-20px targets: Library select checkbox (16x16) and detail button (18x18), Health issue checkboxes 16x16, settings switches 36x20, "Select all" 90x16, Assistant list items 18px tall, home filter input 20px tall. Below the 24px/44px guidance; low | note only |
| A24 | Headers | NOTE | GET /, hashed asset, /sw.js, manifest, favicon, /api/healthz, /api/me, /home | present (from the platform `Server: ZGS`): X-Frame-Options DENY, X-Content-Type-Options nosniff, HSTS 2y preload. index.html / sw.js / manifest: `no-cache`; `/assets/index-*.js`: `public, max-age=31536000, immutable`; /api/me has no cache-control (not public). Missing: CSP, Referrer-Policy, Permissions-Policy (access-2). `X-Powered-By: Express` is disclosed | spec |
| A25 | CORS | NOTE | GET with Origin evil.example, OPTIONS preflight | `cors({credentials:true, origin:true})` reflects any Origin with `Access-Control-Allow-Credentials: true` (app.ts:31). Not exploitable today: session cookie is SameSite=Lax and a cross-site fetch does not send it, the Origin check blocks writes, and Bearer tokens are not ambient. A defence-in-depth gap (any future SameSite change, or a token in a page, makes it live). Preflight 200 | spec |
| A26 | Cookies | PASS | read flags only from both state files | `__Host-cove_session`: Secure, HttpOnly, SameSite=Lax, Path=/, no Domain (correct `__Host-` form), ~30 days. Platform cookies: zalb_* Secure+HttpOnly Lax; `_iam*_client_*` Secure+HttpOnly SameSite=None; `ZD_CSRF_TOKEN` and `_z_identity`, `iamcsr` are not HttpOnly (platform-set, readable by JS, by design of the Catalyst SDK) | spec |
| A27 | Short host | FAIL | https://cove.development.catalystappsail.in | see access-3 | spec |

## Bugs

### access-1 (not a bug after measurement)
The first guess (no X-Frame-Options) was wrong: the platform sends `X-Frame-Options: DENY`. Withdrawn. Note it means the Catalyst embedded sign-in frame needs a same-origin frame that DENY blocks, which the app already handles (see catalyst-client.ts comments).

### access-2 (low): no Content-Security-Policy, Referrer-Policy or Permissions-Policy; `X-Powered-By: Express`
1. GET / and any /api route; read response headers.
Expected: a CSP (even report-only) and `Referrer-Policy`; `x-powered-by` disabled. Actual: none, header present.
Evidence: spec "Content-Security-Policy is present" (test.fail). Suspected file: `artifacts/api-server/src/app.ts` (no helmet, no `app.disable("x-powered-by")`). App bug (hardening). Needs care: the SPA uses inline styles, Iconify (fetches icons from api.iconify.design), the Catalyst SDK iframe and the Smartbrowz thumbnails, so ship as Report-Only first.

### access-3 (high for anyone who types the documented APP_HOST): the short host returns 400 BAD_REQUEST from the gateway for every path

> **Resolved 2026-12-15:** the owner deleted the short host. `APP_HOST` is now the `cove-<zaid>` host and the short-host test was removed. The text below is the original finding.
1. `curl -i https://cove.development.catalystappsail.in/` (also /api/healthz, /home, POST /api/groups).
Expected: the same app as the long host (the README / memory note and app-config.json name it as APP_HOST). Actual: `HTTP/1.1 400`, `{"status":"failure","data":{"error_code":"BAD_REQUEST","message":"We are not able to process your request..."}}`, `Server: ZGS`, a JSESSIONID cookie, no `X-Powered-By: Express`, so the request never reaches the AppSail container. The production short host `https://cove.catalystappsail.in` gives the same 400 (GET only, read-only check).
Cause: platform routing, not app code (the Express app never sees it); the commit "Serve the app on its cove-<zaid> host too: APP_ALT_HOSTS" exists because only the `cove-<zaid>` host works. App implication: `APP_HOST` (the first, "primary" host) is a host nobody can reach, and it is the one used for invite/join redirect mail links (see grep below). Verify in the Catalyst console whether a custom/alias domain needs to be attached to the AppSail, or change APP_HOST to the working host. Evidence: spec "short host" (test.fail). Config/platform issue, not a test limitation.

### access-4 (med): /settings overflows horizontally at 390px, pushing the FAB and bottom nav off-screen
1. Signed in at viewport 390x844 (mobile emulation), open /settings.
Expected: scrollWidth <= 390. Actual: 425 (superadmin) / 421 (zohotest). The "Sign out" button (`button-signout`, x 312-424) and the fixed FAB (x 353-409) and the bottom nav "More" button (x 334-406) are clipped by the viewport; the whole page zooms out and the fixed bottom nav is ~56-62px below the visible area (`navBottomGap` -62), so the bottom navigation is partly unusable on this page. All other routes measure 390.
Evidence: shots `mobile-superadmin-_settings.png`, `mobile-user-_settings.png`; spec "/settings fits 390px" (test.fail). Suspected: the Account/Sign-out row in `artifacts/cove/src/pages/settings.tsx` (flex row with a non-shrinking button, needs `min-w-0`/`flex-wrap`); I did not bisect further. App bug.

### access-5 (med, intermittent): /health overflows at 390px while a "Saved twice" duplicate set is present
Seen once in the second run and once in the third (scrollWidth 509 and 505, offscreen `button-merge-<id> [343,488]`, FAB and More button pushed right). In the first run and after the other tester's data went away there is no overflow (sets: 0). So it needs a duplicate set (another tester's E2E data produced it). Expected: the "Merge N into one" row fits. Suspected: `artifacts/cove/src/components/duplicates.tsx` DuplicateCard header (`flex items-center gap-2`, truncating key span plus non-shrinking button) or an ancestor without `min-w-0` letting a long title widen the card; could not capture the offending box because the data vanished. Test limitation: the mobile route test skips /health while a duplicate set exists and records it in the log rather than failing.

## Not bugs, but worth knowing
- Vault pages for a regular user are not a 404 page: the SPA redirects to /home (`SuperOnly`, App.tsx:46-51). The API 404 is correct, and the `menu-vault` item is absent. A user typing /vault just lands on Home.
- `/auth/join` and `/auth/logout` run before the Origin check (routes/index.ts:36-38 vs :37), so a foreign Origin can POST to /auth/join. It is rate-limited (10/h per IP, 3/h per email) and only creates Catalyst users for allowed addresses; low.
- `sameOrigin` accepts no-Origin requests with cookie auth (fine for browsers, which always send Origin on cross-site POST).
- Superadmin storageState holds sessions for 3 hosts of this project (cove-50048824983, cove, cove-50048971132) plus prod `cove.catalystappsail.in`; only the cove-50048971132 one was used.
- `artifacts/api-server/app-config.json` holds live secrets (self-client secret, refresh token, SESSION_SECRET, COVE_CRON_SECRET, QuickML key, Smartbrowz key). It is gitignored (`.gitignore:77`, not tracked), so fine in git; just make sure it is never copied into a build artifact or shared. I did not use the cron secret.

## Routes tried anonymously
Protected (all 401): GET/POST/PATCH/DELETE for /api/me, /api/auth/catalyst-session, /api/vault/{overview,users,users/1,bookmarks,audit}, /api/workspaces (+/1, /1/activate), /api/groups (+/reorder, /1, /1/password, /1/unlock, /1/share), /api/dials (+/preview, /bulk, /bulk-action, /refresh-layouts, /reorder, /duplicates, /merge, /1, /1/visit, /1/thumbnail, /1/refresh), /api/library/{facets,summary,activity}, /api/tags (+/rename), /api/rediscover, /api/search (+/status, /index, /selections, /history, /pins, /saved, /blocked-domains[/x]), /api/collections (+/suggestions, /1, /1/items, /1/items/remove), /api/link-health (+/check), /api/jobs (+/1), /api/restore-points (+/1, /1/restore), /api/import (+/preview), /api/export, /api/settings (+/ai-key, /ai-key/test), /api/focus/{categories,blocklist}, /api/tokens (+/1), /api/ai/conversations (+/1, /1/messages), /api/invites, /api/does-not-exist.
Public (as designed): /api/healthz 200, /api/desktop/downloads 200, /api/desktop/downloads/x 404, /api/share/x 404, /api/thumbnails/x 404, /api/auth/catalyst-status 200, POST /api/auth/join 400, POST /api/auth/logout 204.
Cron: POST /api/internal/health-sweep 404 without a valid x-cove-cron-key (no key, wrong, empty; GET 401).

## APP_HOST / APP_ALT_HOSTS (grep, findings only)
Config (`artifacts/api-server/app-config.json`, Development): `APP_HOST=cove.development.catalystappsail.in`, `APP_ALT_HOSTS=cove-50048971132.development.catalystappsail.in`. The short host answers **400 BAD_REQUEST from the Catalyst gateway** (access-3), so only the alt host serves the app.

| Where | Host used | Notes |
|---|---|---|
| `lib/catalyst-identity.ts:61` `configuredHosts()` | APP_HOST then APP_ALT_HOSTS | allow-list |
| `catalyst-identity.ts:69,91` `identityHostFor(req Host)` for the server-side identity read `fetch(https://<host>/baas/v1/project/<id>/project-user/current)` | the request's own Host if in the list, else APP_HOST | on the alt host the identity read goes to the alt host (correct, cookies are per host). If a request arrives with an unconfigured Host the read goes to the unreachable APP_HOST and fails (ENOTFOUND/400) so the user looks signed out |
| `catalyst-identity.ts:152` diagnostic log field `host` | APP_HOST | log only |
| `middlewares/auth.ts:150` `sameOrigin` | both hosts allowed (APP_HOST, APP_ALT_HOSTS); only Origin host compared | tested: both accepted, lookalike refused |
| `lib/catalyst-users.ts:13-20,108` `inviteRedirectOf(APP_INVITE_REDIRECT_URL, APP_HOST)` -> `https://<APP_HOST>/sign-in` unless APP_INVITE_REDIRECT_URL (not set in app-config) | **APP_HOST (the unreachable short host)** | used by `inviteCatalystUser` (called from `routes/me.ts:124`, the public /auth/join). It is the `redirect_url` Catalyst puts in the "set your password" mail (`redirectWithLogin` appends `?login=<email>`). So the link people land on after setting a password points at the host that returns 400, unless Catalyst rewrites it. This is the main impact of access-3; fix by setting APP_INVITE_REDIRECT_URL to the working host or APP_HOST to it |
| Reset-password flow | no app-built URL: the page `recover.tsx:23` builds the recovery URL from `window.location.origin` (browser's current host); the reset mail itself is sent by Catalyst (host decided by Catalyst) | |
| Frontend: `catalyst-client.ts:109,110,128,130`, `group-dialogs.tsx:127` (share link), `settings.tsx:412` (extension server URL), `vault.tsx:64` (recover link) | `window.location.origin`, i.e. whichever host the user is on | share links and extension URL therefore carry the long `cove-<zaid>` host |
| `app-config.json` `login_redirect: /home` | relative, platform resolves on the host the sign-in started on | |
| Mail/redirect built from request `Host`/`X-Forwarded-*` | none found (no use of req.hostname/protocol/x-forwarded in API source) | good: no host-header injection into mail links |
| Prod | APP_HOST must equal `cove.catalystappsail.in` (README:79, memory note); prod short host also returned 400 on GET /api/healthz when probed |  |

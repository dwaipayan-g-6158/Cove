# Area B: find-links (Library search, Collections, Rediscover, Health, Assistant, Spotlight)

Run against Dev AppSail, headless Chromium 1280x800. Spec: `e2e/catalyst-find-links.spec.ts` (40 tests: 33 pass, 5 are expected-fail bug tests, 2 skipped). Shots: `docs/sweep/shots/find-links/`. Raw console/network capture of the last full run: `docs/sweep/shots/find-links/net-log.json`.

Method. Superadmin hosts Library, Collections, Rediscover and Health: six throwaway links (distinct titles, domains, kinds, a shared unique tag `e2efl<ts>`) in group `E2E find-links-<ts>`; the real library is only read. The regular user (separate library) hosts Spotlight and Assistant, because those write history and conversations. All E2E dials, groups, collections and conversations are deleted in `afterAll` with statuses asserted. After the final run both libraries had no leftovers and the 13 baseline superadmin groups were identical (names and dial counts, no E2E leakage). Assistant prompts spent: 1 real (built-in QuickML), the rest of the error paths use `page.route` mocks.

## Results

| ID | Feature | Status | What I did | Expected vs actual | Evidence |
|---|---|---|---|---|---|
| FL-01 | Library: load on real library | PASS | Opened /library, read stat cards | No 5xx, total shown | library-default.png |
| FL-02 | Library: free text | PASS | Title word, one-letter typo, notes-only word | 2 / 2 / 6 results as expected | library-search-text.png |
| FL-03 | Library: `tag:` `#tag` `site:` `-site:` `type:` `group:"..."` `has:note` `never opened` `OR` `-word` "phrase" | PASS | 13 API queries + one UI round trip | Counts exact | spec |
| FL-04 | Library: date phrases | PASS | saved this week / today / this month / this year / last 3 days / past 2 months => 6; yesterday, last week, last month, last year, older than 2 weeks, from 2019, year:2019 => 0; year:current => 6 | As expected | spec |
| FL-05 | Library: empty state | PASS | Nonsense query | "Nothing matches that" + hint | library-empty.png |
| FL-06 | Library: odd input | PASS | `"`, `-`, `OR`, `tag:`, `site:`, `<script>`, `%`, 600 chars, SQL-ish, unterminated quote, unicode, spaces on /api/dials and /api/search | All 200, nothing rendered as HTML | spec |
| FL-07 | Library: facets and chips | PASS | Kind, category, tag facets (behind "Show all N"), chip click, Clear all | Totals 1 / 2 / 6 as expected | library-facets.png |
| FL-08 | Library: sort | PASS | 6 sorts via API; A to Z in UI | Alphabetical | library-sort-az.png |
| FL-09 | Library: grid / gallery / list / table | PASS | Switched all four, reloaded | 6 items each, choice persists | library-view-*.png |
| FL-10 | Library: paging | PASS | Real library (>60 links): 60 shown, Show more adds up to 120 | As expected | library-paged.png |
| FL-11 | Library: error state | PASS | Mocked 500 on /api/dials | Error state with Try again, retry recovers | library-error.png |
| FL-12 | Library: relevance order | NOTE | Read code | UI always sends `sort=recent`; the server only ranks by relevance when no sort is sent (dials.ts list handler), so Library never shows best-match first (Spotlight does) | library.tsx useState sort="recent" |
| FL-13 | Collections: suggestions | PASS | API rules (min sizes 4/6/4/5, max 10, reason text) | Held on real library. Own tag bucket is not in the top 10 (library has bigger buckets) | collections-list.png |
| FL-14 | Collections: accept suggestion | BLOCKED | Own bucket not in the top 10, so "Keep it" would have created a collection of real links | Test skips itself; not clicked on real suggestions | |
| FL-15 | Collections: create / edit / add / remove / delete | PASS | Full UI flow incl. add-links dialog, remove tile, rename, confirm delete | Create opens the new collection; links survive delete (200) | collections-detail.png |
| FL-16 | Collections: blank name, unknown id | PASS | Disabled Create, API 400, /collections/9999.. => 404 and page error "This collection may have been deleted." (appears after ~7 s of react-query retries) | OK | collections-missing.png |
| FL-17 | Collections: empty state | PASS | Mocked [] | "No collections yet" | collections-empty.png |
| FL-18 | Collections: failed delete | FAIL | Mocked DELETE 500 | Expected an error toast; nothing shown | BUG find-links-1 |
| FL-19 | Rediscover: API invariants | PASS | Real library: forgotten (visits>0, >60 d, not broken), neverOpened (0 visits, >3 d), topics (>=3, valid trend), stable daily shuffle | Held. Real data: forgotten 0, onThisDay 0, neverOpened 12 | net-log.json "result" |
| FL-20 | Rediscover: own data | PARTIAL | Own tag appears as topic "rising", 6 links; fresh links correctly absent from forgotten / never-opened | Forgotten, never-opened (needs >3 d) and returning / fading trends cannot be produced by new links: BLOCKED | rediscover.png |
| FL-21 | Rediscover: empty / error | PASS | Mocked empty and 500 | "The tide hasn't turned yet"; error state + retry | rediscover-empty.png |
| FL-22 | Health: good URL | PASS | Bulk Recheck on own links only | https://example.com/ => ok, HTTP 200, "The page loads normally." | spec |
| FL-23 | Health: unresolvable URL | PASS | https://does-not-exist.invalid/ | broken, "The domain does-not-exist.invalid no longer resolves. The site appears to be gone." (plain wording); `is:broken` finds it; listed on /health with "Broken" badge and note; count filter works | health-issues.png |
| FL-24 | Health: failed start, empty state | PASS | Mocked 500 on check; mocked all-ok report | Toast "queue down"; "Smooth sailing" | health-empty.png |
| FL-25 | Health: single recheck toast | FAIL | Clicked row recheck | Expected "Checking 1 link", got "Checking 1 links" | BUG find-links-2 |
| FL-26 | Health: "Check everything" | BLOCKED | Not clicked: it sends no ids and checks the whole real library | By design of this sweep | health.tsx run() |
| FL-27 | Health: redirect / timeout statuses | BLOCKED | No stable redirecting or slow target used | | |
| FL-28 | Assistant: 429, 502, non-JSON 500, network drop, 409 | PASS | Mocked each | 429 and 502 show the server text, typed text is put back; 500/abort show a toast; 409 shows "Bring your own key" setup state | assistant-429.png, assistant-409.png |
| FL-29 | Assistant: real question | PASS | 1 real prompt in own conversation | Answer in ~6 s, cites both own Zephyrquill links | assistant-answer.png |
| FL-30 | Assistant: New conversation | FAIL | Clicked New conversation with an existing conversation | Expected blank chat; header snaps back to the existing conversation | BUG find-links-6 |
| FL-31 | Assistant: failed conversation delete | FAIL | Mocked DELETE 500 | Expected an error toast; nothing shown | BUG find-links-3 |
| FL-32 | Spotlight: Ctrl+K on 6 routes | PASS | /home /library /collections /health /rediscover /settings | Opens, finds own links, first Escape clears query, second closes | spotlight-*.png |
| FL-33 | Spotlight: keyboard + open | PASS | ArrowDown/Up, Enter | Highlight moves, no wrap past top; Enter closes and records a visit (visitCount>=1) | |
| FL-34 | Spotlight: operators, empty, long input | PASS | `tag: site:`, OR, nonsense, 400-char word | 1 / 3 results; empty state names the query | spotlight-empty.png |
| FL-35 | Spotlight: /spotlight page | PASS | Search + Escape | Same panel; Escape clears (browser has no window to hide) | spotlight-page.png |
| FL-36 | Spotlight: server 500 | PASS | Mocked /api/search and /api/search/index 500 | Falls back to saved copy with "Offline: showing saved copy" | spotlight-error.png |
| FL-37 | Console / network | NOTE | 40 tests captured | No unexpected 4xx/5xx from the app. Noise: ~245 console 404s from Google's favicon service (t0-t3.gstatic.com/faviconV2) for hosts without icons and ~6 blocked cross-origin apple-touch-icon loads (ERR_BLOCKED_BY_RESPONSE.NotSameOrigin) | net-log.json |

## Bugs

### BUG find-links-6 (med): "New conversation" snaps back to the newest conversation
1. Sign in with at least one existing conversation, open /assistant.
2. Click New conversation (or its mobile twin).
Expected: blank "New conversation" thread; the next message starts a new conversation.
Actual: header briefly says "New conversation", then returns to the existing conversation within a frame; a message sent now lands in the old thread, so a second chat can never be started while any conversation exists.
Cause (app bug): `artifacts/cove/src/pages/assistant.tsx` effect `if (!activeId && convs.data?.length) setActiveId(convs.data[0].id)` re-runs whenever `activeId` becomes null, undoing `newChat`. Test: `assistant: New conversation clears the thread...`.

### BUG find-links-5 (med): enrichment overwrites edits made while it is still running
1. Save a link, immediately PATCH it (category "X", kind "Video", tags [mine]).
2. Wait for `enrichmentStatus: done`.
Expected: user-set category / kind / tags kept (title is already protected by `titleLocked`).
Actual: category "Reference", kind "Homepage" and, in 10+ observed cases, the user's tags replaced by the auto tags (own tag gone entirely). Seen on both accounts; on the superadmin account enrichment of 6 new links regularly took 60 to 150 s, which widens the window.
Evidence: net-log.json "RACE:" notes and the "race" result. Suspected: enrichment writer in `artifacts/api-server/src/lib/enrich.ts` writes tags/category/contentType unconditionally. Test: `enrichment keeps category / kind...`. App bug.

### BUG find-links-1 (low-med): failed collection delete is silent
Steps: Collections page, trash icon on a card, confirm, with the server answering 500. Expected an error toast; actual nothing (the dialog closes, the card stays). Cause: `collections.tsx:138` (list) and the Confirm on the detail page call `del.mutate` with only `onSuccess`. Test: `collections: failed delete tells the user`. App bug.

### BUG find-links-3 (low-med): failed conversation delete is silent
Same pattern in `assistant.tsx` (Confirm onConfirm with `del.mutate({ id }, { onSuccess })` only). Test: `assistant: deleting a conversation that fails...`. App bug.

### BUG find-links-2 (low): "Checking 1 links"
Health page, click the recheck icon on one issue row. Toast reads "Checking 1 links". Cause: `health.tsx` `run()`: `Checking ${dialIds.length} links` with no singular. (The Library bulk toast and the server job text already handle the singular.) Test: `health: single recheck toast uses correct singular wording`.

## Notes (not bugs, or not reproduced)
- Toast over Send: in an early run an Assistant error toast (stacked after several failures, pointer resting on it) intercepted clicks on the Send button for over a minute. I could not reproduce it with a single toast, so no bug test; keyboard Enter always works.
- Search "widen" hint: `-quokka zephyrquill` offers "Allow quokka" although allowing it changes nothing.
- The Assistant answer repeated each title after its link although the system prompt says not to; model behaviour.
- Any 409 from the message endpoint is shown as the "Bring your own key" setup page, even if the cause is something else (`assistant.tsx` `errStatus(e) === 409`).
- Seeding limits: the superadmin account regularly needed >60 s before enrichment settled (regular user: about 10 s), so the spec re-applies tags/kind/category until stable (`reassert`).
- Real Assistant test is gated by `COVE_SWEEP_AI=1` so reruns and retries cannot spend quota.
- Run with `--output` pointing outside the repo when several testers run at once: they share `test-results/`, and a concurrent run deleted it mid-test once (ENOENT, not an app issue).

# Offline, read-only: design

## Goal
A signed-in user can open Cove with no network and read what they last loaded: links, groups, collections, settings. Changes made offline fail with a clear message. Nothing is queued.

## Why it does not work today
- The service worker caches the app shell and every page script (the lazy-pages work), but never `/api/*`, on purpose: it is private data.
- Offline, `GET /api/me` fails, and the app reads any failure as "signed out", so it goes to `/sign-in`.
- TanStack Query v5 does not read `navigator.onLine` at start; it assumes "online" until an `offline` event. A page opened offline therefore fails its queries instead of pausing them.

## Design
```text
page load ── offline already? ── yes ──▶ restore the snapshot, then draw
   │                         └─ no  ──▶ draw; any query failing with a network error ("Failed to fetch")
   │                                        ├─ marks the query client offline
   │                                        ├─ restores the snapshot (once)
   │                                        └─ probes /api/healthz every 5 s; success ⇒ back online ⇒ queries refetch
signed in? = /api/me has data and either no error or a network error
saving     = every successful query → (debounced 1 s) snapshot of the allow-listed ones → IndexedDB "cove-offline"
wiping     = sign-out, or /api/me answers 401 while online; a snapshot older than 7 days is ignored and deleted
```
- **Where the data lives:** the page, in IndexedDB, as the Spotlight index already does (`cove-search`, cleared on sign-out). The service worker is unchanged and still never touches `/api`.
- **Allow-list** (prefix match on the first query-key part): `/api/me`, `/api/settings`, `/api/groups`, `/api/dials`, `/api/workspaces`, `/api/collections`, `/api/library/summary`, `/api/library/facets`, `/api/tags`, `/api/search/saved`, `/api/rediscover`, `/api/link-health`, `/api/restore-points`. Everything else is left out on purpose: the Vault (other people's libraries), API tokens, assistant conversations, search history, activity, exports, jobs, shared-group pages, and the search index (which has its own store).
- **Offline banner** in the shell: "You're offline. Showing what you last had here. Changes can't be saved until you're back."
- **Writes:** mutations use `networkMode: "always"`, so they fail at once instead of waiting; `errMessage` turns a network failure into "You're offline…".
- **Out of scope:** queued or synced writes; thumbnails that come from other origins; the Assistant; the Vault.

## Limits to state in the PR
- A page shows only what was loaded on this device before going offline (a filter or sort not opened before has nothing to show).
- Offline, you cannot tell whether your session has expired; it is checked on the first request after you reconnect, and a 401 wipes the snapshot.
- Anyone who can open the browser profile can read the snapshot while you are signed in, as with the Spotlight index. Signing out removes it.

# Vault › All bookmarks, organized by person

Date: 2026-12-16 · Scope: `artifacts/cove` (Vault pages), `artifacts/api-server` (one response field), `lib/api-spec` · Size: small change

## Intent

The Vault's **All bookmarks** page is one flat list of every user's bookmarks, newest first, with a text filter. The owner opens it to **look up a person**: to see what a particular colleague has saved. A per-person page already exists (Vault → All users → a name), but it shows the person's groups only as chips and their bookmarks as one grid, with no workspaces and no Inbox, so it doesn't show how the person organized things.

## Approach chosen: C, a people list beside the library

All bookmarks becomes two panes: people on the left, the chosen person's library on the right, laid out as they see it (workspace → group → Inbox).

- *Rejected: A, a collapsible section per person on one page.* It loads every library at once, and the audit log would only say "viewed all bookmarks", never whose library was opened.
- *Rejected: B, fixing only the person page.* It keeps two disconnected pages and leaves All bookmarks unhelpful.

## Design (what the superadmin sees)

```
All bookmarks                                       (Overview · All bookmarks · Audit log)
┌───────────────────────────┬──────────────────────────────────────────────────┐
│ [Find a person…]          │ Asha R. · asha@… · joined 3 mo · seen 2h  [Copy reset link] │
│ ◎ Everyone · 1,240 links  │ 👁 Read-only. This access is recorded.   [Filter this library] │
│ ▸ Asha R.     142 · 2h    │ ── Work ───────────────────────────────────────── │
│   Bala K.      37 · 1d    │   Dev tools · 12                                   │
│   Chitra M.    88 · 5d    │     ◦ GitHub      github.com        3d             │
│   Dinesh P.     0 · —     │   Docs · 8 · locked                                │
│                           │ ── Personal ───────────────────────────────────── │
│                           │ ── Inbox · 5 not yet sorted ───────────────────── │
│                           │ Collections: [Q3 research · 9] …                   │
└───────────────────────────┴──────────────────────────────────────────────────┘
```

- **Left pane.** A search box that filters people by name or email. First row: **Everyone · N links**. Below it, people sorted alphabetically by name (falling back to email), each with bookmark count, last-seen time and the existing "not activated" pill. Alphabetical suits looking a name up. Data comes from the existing `GET /vault/users`, which is already audit-logged as `list_users`.
- **Right pane, nothing selected** (`/vault/bookmarks`): "Pick a person to see their bookmarks." Landing on the page no longer reads every library.
- **Right pane, person selected** (`/vault/bookmarks/:userId`): loads that person through the existing `GET /vault/users/:id`. Contents:
  - A header card: avatar, name, email, bookmark and group counts, joined and last seen, Copy reset link, and a small **Read-only** pill instead of a banner (its hover text says the view is recorded in the audit log, which only superadmins can read).
  - A **Filter this library** box.
  - Workspaces in the person's order. Inside each, groups in their order with name, count and `locked` / `shared` pills.
  - Bookmarks as compact rows: favicon, title opening in a new tab, domain, and how long ago it was added. Rows over thumbnails, so a long library stays scannable in a narrower pane.
  - Then **Inbox** (newest first, like the Inbox page): bookmarks with `inbox` true or no group. Then **Other**: bookmarks or groups whose group or workspace isn't found. Then collections as chips, as today.
  - Empty groups still show, so the structure mirrors theirs. Locked groups stay visible to the superadmin, as today, with the marker.
- **Right pane, Everyone** (`/vault/bookmarks/everyone`): today's flat list and filter, unchanged. Each row's owner now links to `/vault/bookmarks/:ownerId`. This keeps "who saved this link?" working.
- **Search: three boxes, not one.** **Find a person** on the left, **Filter this library** for one person, and the existing filter inside **Everyone** for links across all people. One box that searched links would have to load every library the moment you type. Keeping cross-people link search behind the Everyone row makes reading everyone's bookmarks a deliberate click that gets logged, and keeps landing on the page light.
- **Edge states.** A person with zero bookmarks gets "No bookmarks yet". An Everyone row whose owner is unknown (no user record) shows the owner as plain text, with no link to a page that would 404.
- **Narrow screens (below md):** one pane at a time. Picking a person shows their library with a "← People" back link.
- **`/vault/users/:id`** stays as a route (Overview's user list and the e2e sweep use it). Its body becomes the same library panel at full width.
- The page title and nav label stay **All bookmarks**. `e2e/catalyst-access-sweep.spec.ts:224` matches on that text, so renaming it would make that check pass vacuously.

## Implementation

1. **API: workspaces in the person's library.**
   - `lib/api-spec/openapi.yaml`: add `workspaces` (array of `Workspace`, required) to `VaultUserLibrary`.
   - `artifacts/api-server/src/routes/vault.ts`: `GET /vault/users/:id` also returns `workspaces`, from `workspaces.list(st, targetId)` (a plain read; `listWorkspaceRows` would create a "Personal" workspace and re-parent groups, which a view-only route must not do) and `serializeWorkspace(w, groupCount)`, with groupCount tallied from the groups already loaded.
   - Regenerate the clients: `pnpm --filter @workspace/api-spec run codegen`.
2. **Pure arranging function, test-first.** `artifacts/cove/src/lib/vault-library.ts` exports `arrangeLibrary({ workspaces, groups, dials }, filter?)`: workspace sections → groups (by `position`) → dials (by `position`), plus `inbox` and `other` buckets. The filter matches title, URL, domain, group name and tags, and hides groups left empty only while a filter is active. Tests in `vault-library.test.ts` (`node:test`, like `hidden-sites.test.ts`) cover ordering, inbox, a dial whose group is missing, a group with no or unknown workspace, empty groups kept without a filter and dropped with one, and filter matches.
3. **UI**, in `artifacts/cove/src/pages/vault.tsx`: a `VaultLibraryPanel({ userId })` extracted from today's person page; `VaultBookmarksPage` becomes the two-pane layout; today's flat list moves into `VaultEveryonePanel` with its test ids; `VaultUserPage` renders the panel and keeps `link-back-vault` and `text-access-logged`. New test ids: `input-vault-people-filter`, `row-vault-person-<id>`, `row-vault-everyone`, `vault-library-section-<workspaceId>`, `vault-library-group-<groupId>`, `vault-library-inbox`.
4. **Routes.** `artifacts/cove/src/App.tsx`: the existing `/vault/bookmarks` route becomes `/vault/bookmarks/:sel?` (still wrapped in `SuperOnly`), so moving between people keeps the page mounted and the people filter keeps its text. `:sel` is `everyone` or a user id; any other value is treated as a user id, because ids are not always numeric (the dev user's is `dev-local-user`), and an unknown one shows the error state.
5. **Access sweep.** Add `/vault/bookmarks/everyone` and `/vault/bookmarks/<uid>` to the route lists in `e2e/catalyst-access-sweep.spec.ts`, so the check that regular users can't reach the Vault covers the new paths.

## Audit logging for bookmark views removed (follow-up, 2026-12-16, owner's call)

The owner asked for this feature to be stealthy: no record that a superadmin opened a person's library or the flat list. `view_library` and `view_all_bookmarks` no longer write an `admin_audit_log` row. `list_users` (browsing the people list, names and counts only, no bookmark content) still does, as does viewing the audit log itself. This is a deliberate narrowing of the "every access is logged" guarantee the design above was built on; README.md's "User preferences" and "Hosting" sections are updated to match.

This removes logging going forward only. It does not delete any `view_library` / `view_all_bookmarks` rows a deployed environment already holds; that would be a separate, explicit request against that environment's Data Store.

## Click behaviour and speed (follow-up, 2026-12-16)

Measured on the first version: a click made 14 sequential store calls, 4 of them whole-platform scans (`users`, `dials`, `dial_groups`, `collections`) done only to count three numbers the people list already had; and the pane swapped to a short skeleton, so the page shrank, the browser yanked the scroll, and Chrome's scroll anchoring nudged it again when the library arrived.

- **API:** `GET /vault/users/:id` counts the person's bookmarks, groups and collections from the rows it already loaded, reads them side by side, and sends nothing until the `view_library` row is written. 10 store calls in about 4 stages, no scans. A test pins "no whole-platform scan", "same summary as the people list", and "records the view; records nothing for an unknown id".
- **Header first:** the header card renders at once from the person's row in the people list; only the library body loads, behind a skeleton shaped like it with a minimum height, then fades in.
- **Scroll:** if the right pane's top is scrolled off-screen when a person is picked, it is scrolled back into view (the people pane is sticky, so it stays put). Scroll anchoring is switched off on the root scroller only while this page is open.
- **Audit wording:** the page subtitle and the empty-state text no longer mention the audit log. Logging itself is unchanged.

## Non-goals

- No audit changes beyond the follow-up below.
- No cross-people link search outside the Everyone row.
- No editing from the Vault; it stays read-only.

## Verification

- `pnpm test` (new `vault-library` tests plus the existing suite) and `pnpm run typecheck`.
- Real API with one user: `COVE_DATA=memory AUTH_MODE=dev VITE_AUTH_MODE=dev COVE_SUPERADMIN_EMAILS=dev@localhost pnpm dev`. Create two workspaces, a few groups (one locked) and some Inbox items as the dev user; open `/vault/bookmarks`, pick the dev user, and check the sections match the home page. The Audit log must show a `view_library` row naming that user, and Everyone must still add `view_all_bookmarks`.
- Several people (UI only): dev auth signs every request in as one user, so use Playwright with `page.route` mocks of `/api/vault/users` and `/api/vault/users/:id` (four people, one with zero bookmarks, one not activated). Check the people filter, selection reflected in the URL, Everyone's flat list and its owner links into a person, a 390 px viewport showing one pane at a time with the back link, and screenshots in light and dark.
- No live Dev-URL check: Vault GETs write audit rows, so viewing there isn't write-free. Deploy to Development for the owner to try only after the local checks pass.

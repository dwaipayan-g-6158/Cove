# Vault › All bookmarks, organized by person: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Vault's All bookmarks page into a people list beside the chosen person's library, laid out as they organized it (workspace → group → Inbox).

**Architecture:** `GET /vault/users/:id` gains a `workspaces` field. A pure function `arrangeLibrary` (tested alone) turns a library response into sections. `vault.tsx` gets a `VaultLibraryPanel` used by two routes (`/vault/bookmarks/:sel` and `/vault/users/:id`), and today's flat list becomes the Everyone panel.

**Tech Stack:** React + wouter + TanStack Query (orval-generated client), Express, `node:test` via `tsx`, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-vault-bookmarks-by-person-design.md`

## Global Constraints

- Nav label and page title stay **All bookmarks** (`e2e/catalyst-access-sweep.spec.ts:224` matches on that text).
- Vault stays view-only: no write on any new path. Use `workspaces.list(st, targetId)`, never `listWorkspaceRows` (it creates a "Personal" workspace and re-parents groups).
- Landing on `/vault/bookmarks` reads no library. Only `GET /vault/users` (`list_users`) fires.
- Reuse `Favicon`, `Pill`, `RowSkeletons`, `ErrorState`, `PageHeader` from `@/components/common` and `ago` from `@/lib/cove`. Match existing Tailwind classes (`glass`, `rounded-2xl`, `border-border/50`).
- Keep existing test ids: `text-vault-bookmark-count`, `input-vault-bookmarks-filter`, `row-vault-bookmark-*`, `link-back-vault`, `text-access-logged`, `button-copy-reset-link`, `row-vault-user-*`.
- New test ids: `input-vault-people-filter`, `row-vault-person-<id>`, `row-vault-everyone`, `vault-library-section-<workspaceId>`, `vault-library-group-<groupId>`, `vault-library-inbox`.
- Below `md`: one pane at a time, with a "← People" back link.

## Review Focus

- Whitespace-only filter text: behaves as no filter (empty groups stay).
- A filter that matches nothing: "No bookmarks match", not a blank pane or a pile of empty headings (workspace sections with no visible group are dropped while filtering).
- `/vault/bookmarks/<unknown id>`: the 404 from `GET /vault/users/:id` shows `ErrorState`, not a crash.
- A person with zero bookmarks and zero groups: "No bookmarks yet".
- People with no name sort by email; sorting ignores case.
- Everyone row whose owner has no user record (`ownerEmail === ""`): plain text, no link.

---

### Task 1: API returns the person's workspaces

**Files:**
- Modify: `lib/api-spec/openapi.yaml` (`VaultUserLibrary`, ~line 2597)
- Modify: `artifacts/api-server/src/routes/vault.ts` (`GET /vault/users/:id`)
- Regenerate: `lib/api-client-react/src/generated`, `lib/api-zod/src/generated`

**Interfaces:**
- Produces: `VaultUserLibrary.workspaces: Workspace[]` (required), ordered by `position`.

- [ ] **Step 1:** In `VaultUserLibrary`, add `workspaces` (array of `#/components/schemas/Workspace`) to `required` and `properties`.
- [ ] **Step 2:** In the route, import `workspaces as workspacesRepo` from `@workspace/datastore` and `serializeWorkspace` from `../lib/workspaces`; add `workspaces: (await workspacesRepo.list(st, targetId)).map((w) => serializeWorkspace(w, groupsPerWorkspace.get(w.id) ?? 0))`, where `groupsPerWorkspace` is tallied from the already-loaded `groups` by `workspaceId`.
- [ ] **Step 3:** Run `pnpm --filter @workspace/api-spec run codegen`. Expected: generated files change, libs typecheck.
- [ ] **Step 4:** Run `pnpm run typecheck`. Expected: clean.
- [ ] **Step 5:** Commit `lib/api-spec lib/api-client-react lib/api-zod artifacts/api-server/src/routes/vault.ts`: "vault: person library includes workspaces".

### Task 2: `arrangeLibrary`, test-first

**Files:**
- Create: `artifacts/cove/src/lib/vault-library.ts`
- Test: `artifacts/cove/src/lib/vault-library.test.ts`

**Interfaces:**
- Consumes: `Workspace`, `Group`, `Dial` types from `@workspace/api-client-react` (`import type` only, so `tsx --test` needs no runtime import).
- Produces:
  ```ts
  export interface GroupSection { group: Group; dials: Dial[] }
  export interface WorkspaceSection { workspace: Workspace; groups: GroupSection[] }
  export interface ArrangedLibrary {
    sections: WorkspaceSection[];            // workspaces by position
    inbox: Dial[];                           // inbox === true OR groupId === null
    other: { groups: GroupSection[]; dials: Dial[] }; // groups with no/unknown workspace; dials whose group is missing
    matchCount: number;                      // dials visible after the filter
  }
  export function arrangeLibrary(lib: { workspaces: Workspace[]; groups: Group[]; dials: Dial[] }, filter?: string): ArrangedLibrary;
  ```

- [ ] **Step 1: Write failing tests** in `vault-library.test.ts` (`node:test` + `node:assert/strict`, with small `ws()/grp()/dial()` builders that fill the required schema fields). Test names and assertions:
  - "orders workspaces, groups and dials by position, not input order"
  - "inbox collects dials with inbox true or no group, and they leave their group"
  - "a dial whose group is missing goes to other.dials"
  - "a group with null or unknown workspaceId goes to other.groups, dials included"
  - "empty groups and empty workspaces are kept with no filter"
  - "an empty or whitespace-only filter keeps empty groups"
  - "a filter drops empty groups and workspaces left with no groups, and matchCount counts what's visible"
  - "filter matches title, url, domain, group name and tags, case-insensitively" (group-name match keeps all that group's dials)
  - "a filter that matches nothing leaves sections [], inbox [], other empty, matchCount 0"
- [ ] **Step 2:** Run `pnpm --filter @workspace/scripts exec tsx --test ../artifacts/cove/src/lib/vault-library.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `arrangeLibrary` as above. Sort with `a.position - b.position`. A dial matches when its lowercased "title url domain groupName tags" contains the trimmed lowercased filter, with groupName taken from the group list, falling back to `dial.groupName`.
- [ ] **Step 4:** Re-run the test file. Expected: all PASS.
- [ ] **Step 5:** Commit both files: "vault: arrangeLibrary groups a person's library by workspace".

### Task 3: Two-pane page, library panel, routes

**Files:**
- Modify: `artifacts/cove/src/pages/vault.tsx`, `artifacts/cove/src/App.tsx` (next to line 83)

**Interfaces:**
- Consumes: `arrangeLibrary` (Task 2), `VaultUserLibrary.workspaces` (Task 1), `useListVaultUsers`, `useGetVaultUserLibrary`, `useListVaultBookmarks`.
- Produces: `VaultLibraryPanel({ userId }: { userId: string })`, `VaultEveryonePanel()`, rewritten `VaultBookmarksPage` (reads `useParams<{ sel?: string }>()`), `VaultUserPage` rendering the panel.

- [ ] **Step 1:** Extract `VaultLibraryPanel` from `VaultUserPage`: header (name, email, joined, last seen), `CopyResetLink`, read-only notice (`text-access-logged`), a "Filter this library" input, then sections from `arrangeLibrary`: workspace heading (`vault-library-section-<id>`) → group heading with name, count, `locked` / `shared` pills (`vault-library-group-<id>`) → compact rows (Favicon, title as `<a target="_blank" rel="noopener noreferrer">`, domain, `ago(createdAt)`); then Inbox (`vault-library-inbox`, "N not yet sorted"), Other, collections chips as today. Empty states: "No bookmarks yet" (library empty), "No bookmarks match" (filter, `matchCount === 0`).
- [ ] **Step 2:** Move today's flat list into `VaultEveryonePanel`, keeping its test ids; owner cell links to `/vault/bookmarks/${ownerId}` when `ownerEmail` is non-empty, else plain "Unknown user".
- [ ] **Step 3:** Rewrite `VaultBookmarksPage`: left pane (`input-vault-people-filter`, `row-vault-everyone` "Everyone · N links" where N sums `dialCount`, then people sorted by `(name ?? email).toLowerCase()` via `localeCompare`, each `row-vault-person-<id>` with count, `ago(lastSeenAt)` or "—", "not activated" pill; selected row highlighted). Right pane by `sel`: none → prompt text; `everyone` → `VaultEveryonePanel`; else `VaultLibraryPanel userId={sel}`. At `md` and up both panes show; below, show the people list when nothing is selected, else only the right pane with a "← People" link to `/vault/bookmarks`. Keep title "All bookmarks" and `VaultNav`.
- [ ] **Step 4:** `VaultUserPage` renders `VaultLibraryPanel` with `link-back-vault` kept.
- [ ] **Step 5:** In `App.tsx` change the `/vault/bookmarks` route's path to `/vault/bookmarks/:sel?` (one route, so the page isn't remounted when `sel` changes). Treat any `sel` other than `everyone` as a user id.
- [ ] **Step 6:** Run `pnpm run typecheck` and `pnpm test`. Expected: clean, all pass.
- [ ] **Step 7:** Commit `artifacts/cove/src/pages/vault.tsx artifacts/cove/src/App.tsx`: "vault: All bookmarks lists people beside their library".

### Task 4: Access sweep, then visual and real-API checks

**Files:**
- Modify: `e2e/catalyst-access-sweep.spec.ts` (route lists at ~202, ~218, `SA_ONLY` ~503)
- Create (scratchpad, not committed): Playwright script with `page.route` mocks for the several-people check.

- [ ] **Step 1:** Add `"/vault/bookmarks/everyone"` and `"/vault/bookmarks/" + uid` to the two route arrays; add `"/vault/bookmarks/everyone"` to `SA_ONLY`, and in the mobile test append `"/vault/bookmarks/" + <first user id from /api/vault/users>` for the superadmin. Commit "e2e: access sweep covers the new Vault paths".
- [ ] **Step 2 (real API):** run `COVE_DATA=memory AUTH_MODE=dev VITE_AUTH_MODE=dev COVE_SUPERADMIN_EMAILS=dev@localhost pnpm dev`; as the dev user create two workspaces, groups (one locked) and Inbox items; open `/vault/bookmarks`, pick the dev user, compare with the home page; check Audit log for a `view_library` row naming the user, and that Everyone adds `view_all_bookmarks`.
- [ ] **Step 3 (mocked people):** Playwright with mocks of `/api/vault/users` and `/api/vault/users/:id` (four people, one with zero bookmarks, one not activated) plus `/api/vault/bookmarks`. Check the people filter, URL on selection, Everyone's owner links, 390 px one-pane behavior with the back link, and light and dark screenshots.
- [ ] **Step 4:** Report results. No live Dev-URL viewing (audit rows); deploy to Development only after the owner agrees.

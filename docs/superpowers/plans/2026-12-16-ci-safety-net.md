# CI safety net: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run user-isolation, Origin and Vault-gating checks in CI's Tests job, and check the desktop Rust code on every PR that touches it.

**Architecture:** One new test file drives the real Express app over the in-memory Data Store with two users (A = dev user, B = bearer-token user). One new workflow file runs clippy and `cargo test --lib` on Windows when `desktop/**` or the workflow itself changes.

**Tech Stack:** `node:test` via `tsx` (`pnpm test`), Express 5, GitHub Actions, Rust/Tauri.

**Spec:** `docs/superpowers/specs/2026-12-16-ci-safety-net-design.md`

## Global Constraints

- Baseline on this branch before any change: `pnpm test` 339 pass, `pnpm run typecheck` exit 0.
- No production code changes. A real isolation bug found by a test is reported in the PR, not fixed here.
- The repo is public: use `*.test` / `example.test` hosts and emails in tests; no real bookmark data.
- Env is set before the app is imported (auth reads `AUTH_MODE` at load), exactly as in `routes/vault.test.ts`. `COVE_SUPERADMIN_EMAILS` is set to an address nobody uses.
- Request bodies must be valid or the route answers 400 before it checks ownership: use `{title}`, `{name}`, `{password}` (4+ chars), `{enabled}`, `{dialIds}` as the zod bodies in `lib/api-zod` require.
- Stage by explicit path. Every commit ends with the trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Ruling (TDD): these tests cover behaviour that already exists, so they pass on first run. The RED evidence is the mutation run: break one guard, watch its test fail, revert.

## Review Focus

- A negative with no positive twin (a route that 404s for everyone would pass).
- B's attempts that answer 404 but still changed A's row (check the effect, not only the status).
- The Origin test must use cookie auth (as A). Bearer requests skip `sameOrigin`, so testing it as B proves nothing.
- A bad `Bearer cove_…` token must be 401, never fall back to the dev user.
- `/vault/*` 404 is the gate: the same route answers 200 once the caller is listed in `COVE_SUPERADMIN_EMAILS`.
- The desktop workflow's `paths` filter includes the workflow file itself, and the job does not run on PRs that touch neither.

---

### Task 1: Cross-user isolation

**Files:**
- Create: `artifacts/api-server/src/routes/access.test.ts`

**Interfaces:**
- Produces (used by Task 2, same file): `call(as: "A" | "B", method, path, body?, headers?)` returning `{ status, body }`; fixtures `A` and `B` each with `workspaceId`, `groupId`, `dialId`, `collectionId`; `TOKEN_B`.

- [ ] **Step 1:** Create the file with the `vault.test.ts` harness (env, app on port 0, `ds` import). Seed with the datastore repos: user A is the dev user (created by `GET /me`), user B via `ds.users.create(st, "user-b", { email: "b@acme.test", emailVerified: true, activatedAt: new Date() })` plus `ds.apiTokens.create(st, { userKey: "user-b", name: "test", prefix: "cove_test", tokenHash: sha256(TOKEN_B) })` (`sha256` from `../lib/crypto`; `TOKEN_B = "cove_" + "b".repeat(40)`). Each user gets a workspace, a group in it, a dial in the group and a collection holding the dial, all with unique marker titles (`zz-a-private-…`, `zz-b-private-…`).
- [ ] **Step 2:** Test `owner twin`: A and B each get 200 on get/patch/delete-free reads of their own dial, group, workspace and collection (`GET /dials/:id`, `/collections/:id`, `GET /groups`, `/workspaces` list contains the row), and 200 on `PATCH /dials/:id {title}` for their own dial.
- [ ] **Step 3:** Test `B gets 404 on A's rows`: for each of `GET/PATCH/DELETE /dials/:id`, `POST /dials/:id/visit`, `PATCH/DELETE /groups/:id`, `PUT /groups/:id/password`, `PUT /groups/:id/share`, `POST /groups/:id/unlock`, `PATCH/DELETE /workspaces/:id`, `POST /workspaces/:id/activate`, `GET/PATCH/DELETE /collections/:id`, `POST /collections/:id/items`, `POST /collections/:id/items/remove` called as B with A's id: status 404 (valid bodies).
- [ ] **Step 4:** Test `B cannot move or bulk-change A's dials`: `PATCH /dials/<B dial> {groupId: <A group>}` is 404 and B's dial stays in B's group; `POST /dials/bulk-action` as B with A's dial id for `move` (to B's group), `delete`, `pin` and `add_to_collection` (B's collection) answers 200 `{affected: 0}`; `move` of B's own dial into A's group is 404.
- [ ] **Step 5:** Test `A's library is unchanged`: as A, `GET /dials/:id` is 200 with the original title and group, `/groups`, `/workspaces`, `/collections` still list A's rows, and A's collection still holds the dial.
- [ ] **Step 6:** Test `lists never mix`: B's `GET /dials`, `/groups`, `/workspaces`, `/collections` bodies do not contain `zz-a-private`; A's do not contain `zz-b-private`.
- [ ] **Step 7:** Run `pnpm --filter @workspace/scripts exec tsx --test ../artifacts/api-server/src/routes/access.test.ts`. Expected: all pass (these guard existing behaviour).
- [ ] **Step 8 (RED by mutation):** One at a time, remove the owner filter from `oneDial` (`routes/dials.ts`), `ownedGroup` (`lib/library.ts`), `ownedWorkspace` (`lib/workspaces.ts`) and `ownedCollection` (`lib/library.ts`), and from `ownedDialIds`; after each, run the file. Expected: the matching tests fail by name, the others pass. Revert each with `git checkout -- <file>` and confirm `git status` shows only the test file.
- [ ] **Step 9:** Run `pnpm test` and `pnpm run typecheck`. Expected: baseline plus the new tests, 0 fail; exit 0.
- [ ] **Step 10:** Commit `artifacts/api-server/src/routes/access.test.ts`: "tests: users cannot read or change each other's library".

### Task 2: Origin check, bad tokens, Vault gating

**Files:**
- Modify: `artifacts/api-server/src/routes/access.test.ts`

**Interfaces:**
- Consumes: Task 1's `call`, `A`, `B`, `TOKEN_B`.

- [ ] **Step 1:** Test `a foreign Origin cannot write with the session`: `POST /groups {name}` as A with `Origin: https://evil.example.test` is 403 `Cross-origin request refused`; with `Origin: <app origin>` and with no Origin it is 201. The foreign-origin call created nothing (A's `GET /groups` has no group with that name).
- [ ] **Step 2:** Test `a wrong bearer token is refused`: `Authorization: Bearer cove_<40 chars not in the store>` on `GET /me` is 401, not the dev user's profile.
- [ ] **Step 3:** Test `the Vault is invisible to non-superadmins`: as A and as B, `GET /vault/users`, `/vault/bookmarks`, `/vault/audit` are 404. Then set `process.env.COVE_SUPERADMIN_EMAILS` to A's address inside `try/finally`, and A gets 200 on `/vault/users` while B is still 404; restore the variable.
- [ ] **Step 4:** Run the file. Expected: all pass.
- [ ] **Step 5 (RED by mutation):** One at a time make `sameOrigin` call `next()` first, make `requireSuperadmin` always call `next()`, and make `userFromToken` failures fall through to `devLocalUser` (all in `middlewares/auth.ts`). After each, run the file. Expected: the matching test fails by name. Revert with `git checkout -- artifacts/api-server/src/middlewares/auth.ts`.
- [ ] **Step 6:** Run `pnpm test` and `pnpm run typecheck`. Expected: 0 fail; exit 0.
- [ ] **Step 7:** Commit `artifacts/api-server/src/routes/access.test.ts`: "tests: Origin check, bad tokens and Vault gating".

### Task 3: Desktop Rust check on pull requests

**Files:**
- Create: `.github/workflows/desktop-check.yml`

- [ ] **Step 1:** Locally in `desktop/src-tauri` run `cargo clippy -- -D warnings` then `cargo test --lib`. Expected: both exit 0. If clippy fails on existing code, stop and rule on it (fix in a separate commit, or relax with a ledgered reason).
- [ ] **Step 2:** Create the workflow: `name: Desktop check`; `on: pull_request` with `paths: ["desktop/**", ".github/workflows/desktop-check.yml"]`; `concurrency` cancelling superseded runs on the same ref; one job on `windows-latest` with `timeout-minutes: 30`: `actions/checkout@v7`, `dtolnay/rust-toolchain@stable` with `components: clippy`, `swatinem/rust-cache@v2` (`workspaces: ./desktop/src-tauri -> target`), then two steps with `working-directory: desktop/src-tauri`: `cargo clippy -- -D warnings` and `cargo test --lib`. Match the action versions `desktop.yml` already uses.
- [ ] **Step 3:** Parse the YAML (`node -e` with the repo's YAML-capable tooling, or `gh workflow view` after push) and check the `paths` filter by eye. Expected: valid YAML.
- [ ] **Step 4:** Commit `.github/workflows/desktop-check.yml`: "ci: check the desktop Rust code on pull requests".

## Closing checks

- [ ] After pushing, the PR shows a **Desktop check** run (its own path matches the filter) and it passes; `gh run list --workflow desktop-check.yml` shows it. Expected: success.
- [ ] A PR that touches neither `desktop/**` nor the workflow does not start it (state this as unverified if no such PR exists yet; the filter is the evidence).
- [ ] The Tests workflow on the PR is green with the new test file.

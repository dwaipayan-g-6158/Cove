# CI in-memory Data Store Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the `e2e-layout` CI job pass on a fresh clone with no secrets, by giving the API an in-memory Data Store to run against.

**Architecture:** `Store` (lib/datastore) becomes an interface. The current Catalyst-backed class is renamed `CatalystStore`. A new `MemoryStore` implements the same interface over a Map per table, using the real codec so rows round-trip exactly as they do through Catalyst, and a small WHERE evaluator that throws on any syntax outside the vocabulary the app emits. `COVE_DATA=memory` selects it, guarded like the dev login.

**Tech Stack:** TypeScript, node:test run by tsx (`pnpm test`), Express API, Playwright, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-15-ci-memory-datastore-design.md` (branch `ci/memory-data-store`, already created off `main`; its first commit is the spec).

## Global Constraints

- The repo is public: no credentials in CI, and no real bookmark names or hosts in tests or the PR (use `*.example.test` hosts).
- `COVE_DATA=memory` selects the in-memory backend; honoured only when `AUTH_MODE=dev`; refused when `NODE_ENV=production`.
- The production path stays a plain `CatalystStore` with no behaviour change.
- Query syntax outside the supported vocabulary must throw, never return a guess.
- Do not change app behaviour to make a spec pass; report real app bugs in the PR.
- Out of scope: removing `lib/db` (one type import remains in `artifacts/api-server/src/lib/layout.ts`); rewriting the stale Clerk/Postgres lines in `.env.example`.
- Open a PR from `ci/memory-data-store`; do not merge it. No deploy of any kind; Production untouched.
- Commit only the paths a task names (`build-out.txt` and `test-out.txt` in the repo root are someone else's untracked files). Every commit message ends with the trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Baseline before any change: `pnpm test` is 254 passing, `pnpm run typecheck` exits 0.

## Review Focus

Inputs the spec implies but the happy path never meets, most likely first. Each has a named test in the owning task.

1. A value that looks like SQL (`x' OR '1'='1`, `a AND b IN (1)`, a backslash, a quote) inside a quoted literal must compare as plain text. Task 1, `literals written by q() round-trip`.
2. An empty id list (`inList([])` emits `(null)`) must match nothing and not throw; `NOT IN` against a NULL column must be false (SQL semantics). Task 1, `empty IN list` and `NULL semantics`.
3. Ids arrive both quoted and unquoted, and ORDER BY ROWID must sort numerically, not as text, when ids cross a digit boundary (9 to 10). Task 1, `numbers and strings compare by text`; Task 3, `ROWID DESC is numeric`.
4. One user must never see or change another user's rows, and a returned row must be a copy. Task 3, `user_key isolation` and `returned rows are copies`.
5. A typo or a production environment must not silently select the fake. Task 4, `resolveDataBackend refuses`.

---

### Task 1: WHERE evaluator

**Files:**
- Create: `lib/datastore/src/where.ts`
- Test: `lib/datastore/src/where.test.ts`
- Modify: `package.json` (root `test` script: add the glob `"../lib/datastore/src/**/*.test.ts"` so CI's `test` job runs these)
- Modify: `docs/superpowers/specs/2026-12-15-ci-memory-datastore-design.md` (correct the vocabulary line, see Step 5)

**Interfaces:**
- Produces: `compileWhere(where: string): (row: Record<string, unknown>) => boolean` and `class UnsupportedZcqlError extends Error`, both exported from `where.ts`. Compilation throws `UnsupportedZcqlError` (message includes the clause); evaluation never throws.
- Consumes: `q`, `inList` from `./zcql` (tests only).

Supported grammar (anything else throws at compile time): `expr := and (OR and)*`; `and := atom (AND atom)*` (AND binds tighter than OR); `atom := "(" expr ")" | column pred`; `pred := "=" literal | IN list | NOT IN list | IS NULL | IS NOT NULL`; `list := "(" literal ("," literal)* ")"`; `literal := 'text' | number | null`; `column := [A-Za-z_][A-Za-z0-9_]*` (`ROWID` is an ordinary column). Keywords are case-insensitive. A quoted literal is the inverse of `q()` in `zcql.ts`: `''` is a quote, `\\` is a backslash. Semantics: compare by `String(rowValue) === String(literal)`; a null or missing row value makes `=`, `IN` and `NOT IN` false; `IS NULL` is true for null or missing; `col = null` is unsupported (use `IS NULL`); null elements inside an IN list are ignored, so `(null)` matches nothing.

- [ ] **Step 1: Write the failing tests** in `where.test.ts` (`node:test` + `assert/strict`, as in `lib/search-core/src/quick.test.ts`), with `const hit = (where: string, row: Record<string, unknown>) => compileWhere(where)(row);`:

  - `equality and AND`: `hit("user_key = 'u1'", {user_key: "u1"})` is true, with `"u2"` false; `hit("user_key = 'u1' and ROWID is not null", {user_key: "u1", ROWID: "5"})` is true (keywords in any case).
  - `OR binds looser than AND, parentheses override`: `a = '1' OR b = '2' AND c = '3'` is true for `{a:"0",b:"2",c:"3"}` and false for `{a:"0",b:"2",c:"9"}`; `(a = '1' OR b = '2') AND c = '3'` is true for `{a:"1",b:"0",c:"3"}` and false for `{a:"1",b:"0",c:"9"}`.
  - `IS NULL and IS NOT NULL`: a missing column and `null` both satisfy `site_layout IS NULL`; `"x"` does not; `ROWID IS NOT NULL` is true for any row with a ROWID.
  - `numbers and strings compare by text` (Review Focus 3): `ROWID = 12` matches `{ROWID:"12"}`; `ROWID IN ('12','13')` matches `{ROWID:"12"}`; `group_id = '5'` matches `{group_id: 5}`; `status IN ('queued', 'running')` matches `{status:"running"}` and not `"done"`.
  - `NULL semantics` (Review Focus 2): `(group_id IS NULL OR group_id NOT IN (7, 8))` is true for `{group_id:null}` and `{group_id:"9"}`, false for `{group_id:"7"}`; bare `group_id NOT IN (7)` is false for `{group_id:null}`.
  - `empty IN list` (Review Focus 2): `hit("ROWID IN " + inList([]), {ROWID:"1"})` is false and does not throw.
  - `literals written by q() round-trip` (Review Focus 1): for each `v` of `"it's"`, `"back\\slash"`, `"x' OR '1'='1"`, `"a AND b IN (1)"`, `"(paren)"`: `hit("title = " + q(v), {title: v})` is true and `hit("title = " + q(v), {title: v + "x"})` is false.
  - `unsupported syntax throws at compile time`: each of `"a != '1'"`, `"a < 3"`, `"a LIKE 'x%'"`, `"a BETWEEN 1 AND 2"`, `"a = null"`, `"lower(a) = 'x'"`, `"a = 'x' ORDER BY a"`, `""`, `"a = 'unterminated"`, `"a = 'x' AND"` makes `assert.throws(() => compileWhere(w), UnsupportedZcqlError)`.

- [ ] **Step 2: Run the tests to confirm they fail**

  Run: `pnpm --filter @workspace/scripts exec tsx --test ../lib/datastore/src/where.test.ts`
  Expected: FAIL, cannot find module `./where`.

- [ ] **Step 3: Implement `compileWhere` and `UnsupportedZcqlError` in `lib/datastore/src/where.ts`** following the grammar above: a tokenizer (strings, numbers, identifiers/keywords, `( ) , =`) feeding a recursive-descent parser that returns a predicate closure. Any token or construct outside the grammar throws `UnsupportedZcqlError`.

- [ ] **Step 4: Run the tests to confirm they pass**

  Run: `pnpm --filter @workspace/scripts exec tsx --test ../lib/datastore/src/where.test.ts`
  Expected: all tests pass, 0 fail.

- [ ] **Step 5: Wire the tests into CI and correct the spec**

  In root `package.json` add `"../lib/datastore/src/**/*.test.ts"` to the `test` script. In the spec's Constraints section, replace the query-vocabulary bullet's list with: `col = value`, `col IN (...)`, `col NOT IN (...)`, `col IS NULL`, `col IS NOT NULL` (including `ROWID IS NOT NULL`), `AND`, `OR` and parentheses, plus `ORDER BY ROWID [DESC]` passed separately. Values are strings (quoted per `q()`), numbers and `null` inside IN lists; booleans are stored as `'true'`/`'false'`.
  Run: `pnpm test` then `pnpm run typecheck`. Expected: 254 plus the new tests pass; typecheck exits 0.

- [ ] **Step 6: Commit**

  ```bash
  git add -- lib/datastore/src/where.ts lib/datastore/src/where.test.ts package.json docs/superpowers/specs/2026-12-15-ci-memory-datastore-design.md
  git commit -m "datastore: a WHERE evaluator that throws on syntax the app does not use" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>" -- lib/datastore/src/where.ts lib/datastore/src/where.test.ts package.json docs/superpowers/specs/2026-12-15-ci-memory-datastore-design.md
  ```

---

### Task 2: Store interface, CatalystStore rename

**Files:**
- Create: `lib/datastore/src/store.ts`
- Modify: `lib/datastore/src/client.ts`, `lib/datastore/src/index.ts`, `artifacts/api-server/src/middlewares/auth.ts`, `artifacts/api-server/src/lib/catalyst-admin.ts`, and any file `pnpm run typecheck` flags for importing `Store` as a value.

**Interfaces:**
- Produces: `interface Store` in `store.ts`, with exactly these members, signatures copied from today's class: `select<T extends Row>(table: TableName, where: string, orderBy?: string): Promise<T[]>`; `first<T extends Row>(table: TableName, where: string): Promise<T | null>`; `count(table: TableName, where: string): Promise<number>`; `insert<T extends Row>(table: TableName, obj: Row): Promise<T>`; `insertMany(table: TableName, objs: Row[]): Promise<Row[]>`; `update<T extends Row>(table: TableName, rowId: string, patch: Row): Promise<T>`; `remove(table: TableName, where: string): Promise<void>`; `putObject(key: string, body: Buffer | string, contentType?: string): Promise<void>`; `getObject(key: string): Promise<Buffer | null>`; `deleteObject(key: string): Promise<void>`.
- Produces: `class CatalystStore implements Store` (the existing class, renamed, body unchanged) in `client.ts`. `index.ts` exports `type Store`, `CatalystStore`, `appFor` (no value named `Store` remains).

- [ ] **Step 1: Create `store.ts` with the interface** (types only; imports `Row` from `./codec` and `TableName` from `./tables` as type imports).

- [ ] **Step 2: Rename the class in `client.ts` to `CatalystStore`, add `implements Store`, update `index.ts` exports, and replace both `new Store(...)` call sites** (`auth.ts` line 28, `catalyst-admin.ts` `adminStore`) with `new CatalystStore(...)`. Where typecheck says `Store` is a type, change the import to `import type`.

- [ ] **Step 3: Verify no behaviour change**

  Run: `pnpm run typecheck` then `pnpm test`
  Expected: typecheck exits 0 (4 projects); tests still 254 plus Task 1's, all passing. `git grep -n "new Store(" -- artifacts lib` prints nothing.

- [ ] **Step 4: Commit**

  ```bash
  git add -- lib/datastore/src artifacts/api-server/src
  git commit -m "datastore: Store becomes an interface; the Catalyst class is CatalystStore" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
  ```

---

### Task 3: MemoryStore

**Files:**
- Create: `lib/datastore/src/memory.ts`
- Test: `lib/datastore/src/memory.test.ts`
- Modify: `lib/datastore/src/index.ts` (export `MemoryStore`, `sharedMemoryStore`)

**Interfaces:**
- Consumes: `Store` (Task 2), `compileWhere` (Task 1), `encodeRow`, `decodeRow` (`codec.ts`), `T` (`tables.ts`).
- Produces: `class MemoryStore implements Store` with `constructor(firstRowId: bigint = 1_000_000_000_000_000n)`; `sharedMemoryStore(): MemoryStore`, a process-wide singleton.

Behaviour the tests pin: rows are stored encoded (`encodeRow` on write, `decodeRow` on read), so booleans, JSON columns and dates round-trip through the real codec. One ROWID counter is shared by all tables; ROWIDs are decimal strings. `orderBy` accepts only `ROWID` or `ROWID DESC` (any case), compared as BigInt; anything else throws `UnsupportedZcqlError`. `update` merges the encoded patch into the stored row and returns the whole decoded row; an unknown ROWID rejects. Unique columns (a small map in `memory.ts`, taken from what the repo code already declares): `dial_groups.share_slug` (`artifacts/api-server/src/routes/groups.ts` retries on duplicates) and `user_settings.user_key` (`repo/settings.ts`). A duplicate on insert or update rejects with an Error whose `code` is `"DUPLICATE_VALUE"` and whose message contains `Duplicate`; null values never conflict. The store does not validate column names or types (it has no schema); that gap is stated in the PR.

- [ ] **Step 1: Write the failing tests** in `memory.test.ts` (fresh `new MemoryStore()` per test unless noted):

  - `round-trips through the codec`: insert into `T.dials` `{user_key: "u1", url: "https://a.example.test", pinned: true, tags: ["x"], created_at: new Date("2026-01-02T03:04:05Z")}`; the returned row has `id` matching `/^\d+$/`, `pinned === true`, `tags` deep-equal `["x"]` and `created_at === "2026-01-02T03:04:05.000Z"`; `first(T.dials, "pinned = 'true'")` finds it and `count(T.dials, "pinned = 'false'")` is 0.
  - `ROWID DESC is numeric` (Review Focus 3): `new MemoryStore(8n)`, four inserts get ids `"8","9","10","11"`; `select(T.dials, "ROWID IS NOT NULL", "ROWID DESC")` returns ids `["11","10","9","8"]`; default order is ascending; `select(..., "title")` rejects with `UnsupportedZcqlError`.
  - `user_key isolation` (Review Focus 4): two users' dials; `select(T.dials, "user_key = 'u1'")` returns only u1's; `remove(T.dials, "user_key = 'u1' AND ROWID = <u2's id>")` matches nothing and leaves u2's row in place.
  - `returned rows are copies` (Review Focus 4): push onto the `tags` of a selected row; a second `select` still shows the original `tags`.
  - `update merges and returns the whole row`: patch `{title: "b"}` keeps other columns; a patch key set to `undefined` leaves the column unchanged; `update(T.dials, "999", {...})` rejects.
  - `unique columns`: two `dial_groups` with the same `share_slug` reject (`code === "DUPLICATE_VALUE"`, message matches `/duplicate|unique/i`); two groups with `share_slug: null` both insert; two `user_settings` rows for one `user_key` reject; updating a slug to an existing one rejects.
  - `insertMany keeps input order`: ROWIDs strictly increase in input order; `count` matches.
  - `objects`: `putObject` then `getObject` returns identical bytes for `Buffer.from([0, 255, 1])`; a string body returns its UTF-8 bytes; mutating the returned Buffer does not change a second `getObject`; missing key returns `null`; `deleteObject` of a missing key does not throw.
  - `sharedMemoryStore is one instance`: `assert.equal(sharedMemoryStore(), sharedMemoryStore())`.
  - `the real repos run on it`: `userSettings.get(st, "u1")` called twice returns the same `rowId` (create, then read); `users.create` then `users.byId` and `users.byEmail` find the user; with two `T.dials` rows (one `group_id` null, one `7`), `dials.listForUser(st, "u1", "(group_id IS NULL OR group_id NOT IN (7))")` returns only the first (compare `normalizedUrl`).

- [ ] **Step 2: Run the tests to confirm they fail**

  Run: `pnpm --filter @workspace/scripts exec tsx --test ../lib/datastore/src/memory.test.ts`
  Expected: FAIL, cannot find module `./memory`.

- [ ] **Step 3: Implement `MemoryStore` and `sharedMemoryStore` in `lib/datastore/src/memory.ts`** (one Map per table keyed by ROWID, one Map for objects). `memory.ts` must not import `./client` (that pulls in the Catalyst SDK).

- [ ] **Step 4: Run the tests to confirm they pass**

  Run: `pnpm --filter @workspace/scripts exec tsx --test ../lib/datastore/src/memory.test.ts`
  Expected: all pass. Then `pnpm run typecheck` exits 0.

- [ ] **Step 5: Commit**

  ```bash
  git add -- lib/datastore/src/memory.ts lib/datastore/src/memory.test.ts lib/datastore/src/index.ts
  git commit -m "datastore: an in-memory Store for CI" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
  ```

---

### Task 4: Select the backend

**Files:**
- Create: `artifacts/api-server/src/lib/data-backend.ts`
- Test: `artifacts/api-server/src/lib/__tests__/dataBackend.test.ts`
- Modify: `artifacts/api-server/src/middlewares/auth.ts` (`store(req)`), `artifacts/api-server/src/lib/catalyst-admin.ts` (`adminStore()`), `.env.example` (add commented `# COVE_DATA=memory` under the local dev login block, with one line saying it needs `AUTH_MODE=dev` and holds data only until the process exits)

**Interfaces:**
- Consumes: `CatalystStore`, `appFor`, `sharedMemoryStore`, `type Store` from `@workspace/datastore`.
- Produces: `type DataBackend = "catalyst" | "memory"`; `resolveDataBackend(env: Record<string, string | undefined>): DataBackend` (pure); `const DATA_BACKEND: DataBackend` (resolved from `process.env` at import, so a bad setting stops the server at boot, and logs a `warn` when `"memory"`, like `AUTH_MODE=dev` does); `requestStore(req: IncomingMessage): Store`.

Rules for `resolveDataBackend`: `COVE_DATA` unset, empty or `"catalyst"` gives `"catalyst"`; `"memory"` gives `"memory"` only when `AUTH_MODE === "dev"` and `NODE_ENV !== "production"`, otherwise throws an Error starting `COVE_DATA=memory` and naming the missing condition (`AUTH_MODE=dev` or `production`); any other value throws `Unknown COVE_DATA "<value>"`.

- [ ] **Step 1: Write the failing tests** (`resolveDataBackend refuses`, Review Focus 5): `({})` and `({COVE_DATA: ""})` and `({COVE_DATA: "catalyst"})` give `"catalyst"`; `({COVE_DATA: "memory", AUTH_MODE: "dev"})` gives `"memory"`; `assert.throws` with message matching `/AUTH_MODE=dev/` for `({COVE_DATA: "memory"})` and `({COVE_DATA: "memory", AUTH_MODE: "prod"})`; matching `/production/` for `({COVE_DATA: "memory", AUTH_MODE: "dev", NODE_ENV: "production"})`; matching `/Unknown COVE_DATA/` for `({COVE_DATA: "memroy"})`.

- [ ] **Step 2: Run to confirm failure**

  Run: `pnpm --filter @workspace/scripts exec tsx --test ../artifacts/api-server/src/lib/__tests__/dataBackend.test.ts`
  Expected: FAIL, cannot find module `../data-backend`.

- [ ] **Step 3: Implement `data-backend.ts`; replace `new CatalystStore(appFor(req))` in `auth.ts` with `requestStore(req)`; at the top of `adminStore()` return `sharedMemoryStore()` when `DATA_BACKEND === "memory"`** (so startup recovery and the cron route see the same data as requests). `data-backend.ts` reads `process.env` directly and must not import `auth.ts`.

- [ ] **Step 4: Verify**

  Run: the single test file (expect pass), then `pnpm run typecheck` (exit 0) and `pnpm test` (all pass).
  Production path check: `git diff -- artifacts/api-server/src/middlewares/auth.ts artifacts/api-server/src/lib/catalyst-admin.ts` shows that with `COVE_DATA` unset both sites still build `new CatalystStore(appFor(req))` / the existing admin app exactly as before.

- [ ] **Step 5: Commit**

  ```bash
  git add -- artifacts/api-server/src/lib/data-backend.ts artifacts/api-server/src/lib/__tests__/dataBackend.test.ts artifacts/api-server/src/middlewares/auth.ts artifacts/api-server/src/lib/catalyst-admin.ts .env.example
  git commit -m "api: COVE_DATA=memory selects the in-memory Store (dev login only)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
  ```

---

### Task 5: CI workflow

**Files:**
- Modify: `.github/workflows/tests.yml` (job `e2e-layout` only), `playwright.config.ts` (the comment above `defineConfig`)

- [ ] **Step 1: Edit `tests.yml`.** In `e2e-layout`: delete the `services:` block (Postgres), the `DATABASE_URL` env line and the `pnpm run db:push` step; add `COVE_DATA: memory` to the job `env`. Keep the job name `e2e-layout`, every other env var, and every other step as they are. In `playwright.config.ts` change the comment's run instructions from `pnpm db:start && pnpm dev` to `COVE_DATA=memory AUTH_MODE=dev pnpm dev`.

- [ ] **Step 2: Check the diff** with `git diff -- .github/workflows/tests.yml playwright.config.ts`. Expected: only deletions of the three Postgres items plus the one added env line and the comment edit; the `test` job is untouched. (The workflow itself is exercised by Task 6.)

- [ ] **Step 3: Commit**

  ```bash
  git add -- .github/workflows/tests.yml playwright.config.ts
  git commit -m "ci: e2e-layout runs against the in-memory Data Store; drop Postgres" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
  ```

---

### Task 6: Run the specs, triage, open the PR

**Files:** any e2e spec or app file only as the triage below allows; otherwise none.

- [ ] **Step 1: Start the stack locally with the in-memory store.** Ports 5173 and 8080 must be free (`curl -s localhost:5173` and `curl -s localhost:8080` return nothing); if something answers, stop and ask, never kill it. Start in the background with logs in the session scratchpad, not the repo: `COVE_DATA=memory AUTH_MODE=dev VITE_AUTH_MODE=dev API_PORT=8080 WEB_PORT=5173 BASE_PATH=/ SESSION_SECRET=ci-only-not-a-secret-0123456789abcdef DEV_USER_EMAIL=dev@localhost pnpm dev`. Wait for both ports (same loop as CI).
  Expected: the log contains the `COVE_DATA=memory` warning, and `curl -s -o /dev/null -w "%{http_code}" http://localhost:8080/api/me` prints `200` (it printed `500` before).

- [ ] **Step 2: Run the three specs exactly as CI does** (Chromium is already installed locally):
  `pnpm exec playwright test e2e/layout.spec.ts`
  `COVE_API=http://localhost:8080 pnpm exec playwright test e2e/extension.spec.ts --project=chromium`
  `pnpm exec playwright test e2e/pwa.spec.ts --project=chromium`
  Expected: all pass. For any failure, read the trace and server log and put it in one bucket:
  - **MemoryStore gap** (`UnsupportedZcqlError` in the log, or data that differs from what Catalyst would return): add a failing test in `where.test.ts` or `memory.test.ts`, fix the store, re-run.
  - **Stale test expectation** (the app is right, the spec predates a deliberate change): update the spec line; name it and the change that made it stale in the commit message.
  - **Real app bug**: leave the app and the spec as they are; mark the test `test.fixme` with a one-line reason only if it would otherwise keep CI red, and list it in the PR body with the failing assertion.

- [ ] **Step 3: Stop the dev server, then run `pnpm run typecheck` and `pnpm test`.** Expected: exit 0 and all tests passing.

- [ ] **Step 4: Commit any triage changes** (explicit paths only), push the branch with `git push -u origin ci/memory-data-store`, and open a PR to `main` using the `pr` skill template. Evidence: before is the last `main` run (`e2e-layout` failed, `GET /me → 500`, 30 of 30 recent runs red); after is this PR's `e2e-layout` run. Merge Danger: two-way door; blast radius CI only, because production still builds `CatalystStore` and the memory store refuses to start under `NODE_ENV=production`. State plainly what the fake cannot prove (column names and types, real ZCQL quirks) and that the live suite against Development remains the Catalyst check. Do not merge.

- [ ] **Step 5: Watch CI to completion** (`gh run watch` on this branch's run). Expected: `test` and `e2e-layout` both succeed. If `e2e-layout` fails only in CI, download the `playwright-e2e` artifact, triage with the same three buckets, and push fixes. Report the final state and any listed app bugs.

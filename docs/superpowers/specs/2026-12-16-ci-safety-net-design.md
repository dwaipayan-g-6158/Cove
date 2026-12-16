# CI safety net: isolation tests and a desktop check on every PR

Date: 2026-12-16 · Scope: `artifacts/api-server` (one test file), `.github/workflows` (one new file) · Size: medium, no production code changes

## Intent

Two promises are only checked by hand today:

1. **One user never reads or changes another's rows, a foreign-origin write is refused, and the Vault is invisible to everyone but the superadmin.** The only checks are `e2e/catalyst-access-sweep.spec.ts` and `catalyst-roles.spec.ts`, which need the live Development app and saved sign-ins. The only API route test in CI is `routes/vault.test.ts`.
2. **The desktop app's Rust code compiles, passes clippy and its unit tests** (`bridge.rs` holds the loopback server with the Origin/Host checks). `desktop.yml` runs only on a `desktop-v*` tag or by hand.

Both gaps matter before the next two themes change code under these promises.

## Decisions

- **`routes/access.test.ts`** follows `vault.test.ts`: the real Express app on port 0 over the in-memory Data Store (`pnpm test`, so CI's Tests job runs it with no secrets).
- **Two users.** In dev auth every cookie-less request is the dev user, so user A is the dev user and user B is a second user with a hashed `cove_…` token in the memory store, called with `Authorization: Bearer`. (Bearer requests skip `sameOrigin`, so the Origin check is tested as A.)
- **Every negative has a positive twin.** B gets 404 on A's dials, groups, workspaces and collections for get/patch/delete/move/lock/share/activate/add-items, and the same call on B's own row succeeds. A route that 404s for everyone cannot pass.
- **Effects are checked, not only statuses.** After B's attempts, A reads their rows back unchanged; a bulk action with A's ids answers `affected: 0`.
- **Origin.** A cookie write with a foreign `Origin` is 403; with the app's own origin or none it succeeds.
- **Vault.** `/vault/*` is 404 for A and B while neither is listed in `COVE_SUPERADMIN_EMAILS`, and 200 for A once the same env var lists A (read at call time), so the 404 is the gate and not a missing route.
- **Proof the test bites.** Each guard is broken on purpose (owner filter in a dial, group, workspace and collection lookup; `sameOrigin`; `requireSuperadmin`), the matching test is watched failing, then the change is reverted. The failing names go in the PR.
- **Desktop job in its own file**, `.github/workflows/desktop-check.yml`, not in the tag-triggered `desktop.yml`. It runs on `pull_request` with `paths: desktop/**` plus its own path, so the PR that adds it proves it runs. `windows-latest`: `cargo clippy -- -D warnings` and `cargo test --lib` in `desktop/src-tauri`. macOS-only code still compiles in the release job.

## Not changing

- No route, middleware or repo code. If a test finds a real isolation bug, it is reported in the PR, not fixed here.
- `desktop.yml` and the Catalyst Playwright suites.

## Verify

`pnpm test` (baseline 339 on this branch, more after), `pnpm run typecheck`; the mutation runs above; `cargo clippy -- -D warnings` and `cargo test --lib` locally; then on GitHub, this PR shows the Desktop check running (its own path matches the filter), and a PR that does not touch `desktop/` or the workflow file does not start it.

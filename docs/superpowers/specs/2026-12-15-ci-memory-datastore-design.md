# CI backend: an in-memory Data Store for the e2e-layout job

Date: 2026-12-15. Status: approved by the owner in conversation.

## Intent and why

The `e2e-layout` CI job has failed on every run on `main` since the move to Catalyst (`7f26a1c`). It starts the API in
`AUTH_MODE=dev` with a Postgres database, but all data access now goes to the Catalyst SDK, which has no credentials in
CI, so every data request returns 500 (`lib/datastore/src/client.ts`, `appFor`). The goal is a CI check that means
something again: red means a regression, not a known break.

## Goals

- `e2e-layout` (layout, extension and PWA specs) runs green on a fresh clone with no secrets, including on forks.
- The in-memory backend is selected with `COVE_DATA=memory`; production behaviour is unchanged.
- Unsupported query syntax fails loudly, so drift from real ZCQL shows up as a failing test.

## Non-goals

- Proving behaviour against real Catalyst (the live suite, `playwright.catalyst.config.ts`, stays the check for that).
- Removing `lib/db` (one type import remains in `artifacts/api-server/src/lib/layout.ts`) or rewriting the stale
  Clerk/Postgres lines in `.env.example`.
- Changing app behaviour to make a spec pass. Real app bugs found are reported in the PR.

## Anti-goals

A fake that silently returns wrong answers for syntax it does not understand, or one that can be switched on in production.

## Constraints

- The repo is public: no credentials in CI.
- The data layer talks only to `Store`: 7 data methods (`select`, `first`, `count`, `insert`, `insertMany`, `update`,
  `remove`) and 3 object methods (`putObject`, `getObject`, `deleteObject`). It is created in two places:
  `middlewares/auth.ts` (`store(req)`) and `lib/catalyst-admin.ts` (`adminStore()`).
- Query vocabulary the repo layer emits (`where` text passed to the Store): `col = value`, `col IN (...)`, `col NOT IN (...)`,
  `col IS NULL`, `col IS NOT NULL` (including `ROWID IS NOT NULL`), `AND`, `OR` and parentheses. `ORDER BY ROWID [DESC]` is passed
  separately. Values are strings (quoted per `q()`), numbers, and `null` inside IN lists; booleans are stored as `'true'`/`'false'`.

## Approaches considered

1. **In-memory Data Store behind the existing `Store` seam (chosen).** No secrets, fast, hermetic. Risk: drift from real
   ZCQL, handled by throwing on anything outside the vocabulary above.
2. Real Catalyst from CI. Truest, but needs a dedicated project and a refresh token in GitHub, forks cannot run it, and
   tests would write to a real Data Store.
3. Mock `/api` in the browser tests. No server change, but it only checks the UI and the extension spec needs a real server.

## Design

- `Store` becomes an interface; the current class is renamed `CatalystStore`. A new `MemoryStore` keeps a map per table,
  assigns increasing numeric `ROWID`s, implements the same methods, evaluates the WHERE vocabulary above, and keeps objects in a map.
- `COVE_DATA=memory` selects it, honoured only when `AUTH_MODE=dev` and refused when `NODE_ENV=production`. One factory
  replaces the two creation sites.
- Unit tests feed `MemoryStore` the exact query shapes the repo layer builds.
- `tests.yml`: drop the Postgres service, `db:push` and `DATABASE_URL`; set `COVE_DATA=memory`. Job name unchanged.
- Run the three specs; fix stale test expectations; list genuine app bugs in the PR.
- Branch `ci/memory-data-store` off `main`; open a PR, do not merge without being asked.

## Left to the builder

Exact file names and the shape of the factory, as long as the production path stays a plain `CatalystStore`.

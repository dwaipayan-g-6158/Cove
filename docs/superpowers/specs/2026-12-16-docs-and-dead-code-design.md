# Docs and dead code: stop describing the stack Cove left

Date: 2026-12-16 · Scope: README, `.env.example`, `package.json`, `lib/db`, `AGENTS.md`, CI Node version · Size: small, no behaviour change

## Intent

Cove runs on Zoho Catalyst: Native Auth, Data Store, Stratus, SmartBrowz and QuickML. The README, `.env.example`, root scripts and one whole package (`lib/db`) still describe the Postgres + Drizzle + Clerk stack it replaced. A newcomer following the README cannot start the app. This change makes the docs and config match what the code does, and removes what nothing uses.

## Decisions

- **Local run goes through `.env.example`.** A no-`.env` boot fails: the API needs `API_PORT` and Vite needs `WEB_PORT`. The README therefore says `copy .env.example .env`, and `.env.example` defaults to `COVE_DATA=memory` + `AUTH_MODE=dev` (dev sign-in, in-memory Data Store, nothing to provision). One path works the same in PowerShell, cmd and bash, unlike inline `VAR=x pnpm dev`.
- **`.env.example` lists what the code reads**, built from `process.env.*` and `import.meta.env.*`, in two groups: local development, and optional features (page capture, embeddings, built-in AI, desktop downloads). The `APP_*` deploy variables are not listed: `scripts/write-app-config.mjs` writes them from `.secrets/app.json`.
- **`lib/db` is deleted.** Its one consumer is a type import in `artifacts/api-server/src/lib/layout.ts`. `SiteBlockKind`, `SiteBlock` and `SiteLayoutData` move to `@workspace/datastore` (`lib/datastore/src/repo/library.ts`, where `siteLayout` is typed `unknown` today). That removes the drizzle, drizzle-zod and pg dependencies, the `db:*` root scripts (Windows `pg_ctl` paths), the tsconfig references, the `drizzle-orm` catalog entry, and `scripts/app-drop-clerk.mjs` (a one-off that already ran). `@clerk/shared` goes from `allowBuilds`.
- **Node 24.** AppSail's stack is `node24` (`scripts/write-app-config.mjs`) and the README says 24, so `tests.yml` moves from 22 to 24. `desktop.yml` stays on 20: it only zips the extension and builds the Tauri shell.
- **AI wording.** The assistant uses a built-in QuickML model with a daily limit; a user's own Claude key replaces it. Embeddings search is optional. Tags and categories still come from rules only.
- **`GLOSSARY.md`** is created from the README's own definitions so `AGENTS.md` stops pointing at a missing file. `docs/adr/` is not created: `docs/agents/domain.md` says it appears when a decision is recorded.

## Not changing

- The user's local `.env` (ignored, holds the old Postgres/Clerk keys).
- Historical comments in `lib/datastore` (`Drizzle`, `Postgres ON DELETE CASCADE`) and test fixtures that mention Postgres as bookmark content.
- Other one-off scripts in `scripts/` and the `.cl-*` Clerk CSS in `index.css`: reported in the PR, not removed.

## Verify

`pnpm install --frozen-lockfile` (lockfile diff is removals only), `pnpm run typecheck`, `pnpm test` (339 before), `pnpm run build`. Then a fresh clone in the scratchpad: follow the new README with the memory store and confirm `/api` answers and the UI loads.

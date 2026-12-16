# Docs and dead code: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the README, `.env.example` and root config describe the Catalyst stack Cove runs on, and delete the Postgres/Drizzle/Clerk leftovers nothing uses.

**Architecture:** The layout types move into `@workspace/datastore` so `lib/db` has no consumer. Then `lib/db`, its dependencies, scripts and references are removed and the lockfile refreshed. Docs and CI follow.

**Tech Stack:** pnpm 12 workspaces, TypeScript project references, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-16-docs-and-dead-code-design.md`

## Global Constraints

- No behaviour change. Baseline on the untouched tree: `pnpm run typecheck` exit 0, `pnpm test` 339 passing, `pnpm run build` exit 0.
- Ruling (TDD): there is no new behaviour to write a failing test for, so each task's gate is typecheck plus the existing suite (the layout tests in `artifacts/api-server/src/lib/__tests__/layout.test.ts` cover the moved types' consumer). Do not invent tests.
- Stage by explicit path. The repo root holds someone's untracked files (`FAIL`, `{const`, `*.log`, `.env`, `.secrets`). Never `git add -A`.
- The repo is public: no real hosts or emails in new text; use `dev@localhost` and `*.example.test`.
- Delete only what the spec names. Report other leftovers in the PR.
- Every commit message ends with the trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Deploy nothing. Do not touch the user's local `.env`.

## Review Focus

- The lockfile diff after removing `lib/db` is removals only (no version bumps of unrelated packages).
- `pnpm install --frozen-lockfile` passes with pnpm 12 (the version CI pins).
- `artifacts/api-server/tsconfig.json` and the root `tsconfig.json` no longer reference `lib/db`; `tsc --build` has no dangling reference.
- The README's run steps work from a fresh clone, not just from this checkout (which has `.env`, `node_modules` and built `dist`).
- No remaining text hit for `@workspace/db`, `drizzle`, `DATABASE_URL`, `db:push`, or `CLERK` outside the files the spec lists as left alone.

---

### Task 1: Move the layout types into `@workspace/datastore`

**Files:**
- Modify: `lib/datastore/src/repo/library.ts` (add the types; type `siteLayout`)
- Modify: `artifacts/api-server/src/lib/layout.ts:11`

**Interfaces:**
- Produces: `SiteBlockKind`, `SiteBlock`, `SiteLayoutData` exported from `@workspace/datastore` (via the existing `export * from "./repo/library"`).
- Consumes: nothing.

- [ ] **Step 1:** In `lib/datastore/src/repo/library.ts`, add `SiteBlockKind`, `SiteBlock` and `SiteLayoutData`, copied exactly from `lib/db/src/schema/library.ts:23-37` (`k`, `x`, `y`, `w`, `h`, `c`; `v: 1`, `bg`, `blocks`). Leave the `siteLayout: unknown` field alone: typing it would force casts at every reader and is not in scope.
- [ ] **Step 2:** In `layout.ts`, change the import to `from "@workspace/datastore"`. Keep `export type { SiteLayoutData }` so `enrich.ts`, `thumbnails.ts` and `dials.ts` still import it from `./layout`.
- [ ] **Step 3:** Run `pnpm run typecheck`. Expected: exit 0.
- [ ] **Step 4:** Run `pnpm test`. Expected: 339 pass, 0 fail.
- [ ] **Step 5:** Commit `lib/datastore/src/repo/library.ts artifacts/api-server/src/lib/layout.ts`: "datastore: own the page-layout types".

### Task 2: Delete `lib/db` and the Postgres/Clerk leftovers

**Files:**
- Delete: `lib/db/` (the whole folder, including ignored `dist`, `node_modules`, `tsconfig.tsbuildinfo`), `scripts/app-drop-clerk.mjs`
- Modify: `package.json` (remove `db:start`, `db:stop`, `db:status`, `db:push`), `tsconfig.json` (remove the `./lib/db` reference), `artifacts/api-server/tsconfig.json` (same), `artifacts/api-server/package.json` (remove `@workspace/db`), `pnpm-workspace.yaml` (remove the `drizzle-orm` catalog line and `'@clerk/shared': true`)
- Regenerate: `pnpm-lock.yaml`

**Interfaces:**
- Consumes: Task 1 (nothing imports `@workspace/db` any more). Check with `grep -rn "@workspace/db" artifacts lib scripts --include=*.ts --include=*.tsx --include=*.mjs --include=*.json`. Expected: no hits outside `lib/db`.

- [ ] **Step 1:** Run the grep above. Expected: no hits outside `lib/db`.
- [ ] **Step 2:** `git rm -r lib/db scripts/app-drop-clerk.mjs`, then delete the leftover ignored folder (`rm -rf lib/db`).
- [ ] **Step 3:** Make the config edits listed under Files.
- [ ] **Step 4:** Run `pnpm install`. Expected: lockfile updates; no network errors. Run `git diff --stat pnpm-lock.yaml` and read the diff: only removals (the `lib/db` importer, drizzle, drizzle-zod, pg, drizzle-kit and their now-unused transitive packages).
- [ ] **Step 5:** Run `pnpm install --frozen-lockfile`. Expected: "Lockfile is up to date", exit 0.
- [ ] **Step 6:** Run `pnpm run typecheck` and `pnpm run build`. Expected: both exit 0.
- [ ] **Step 7:** Commit by explicit path (`git add -u` is fine only after `git status --short` shows no unrelated tracked changes): "remove lib/db and the Postgres/Clerk leftovers".

### Task 3: README and `.env.example` match the Catalyst stack

**Files:**
- Modify: `.env.example`, `README.md`, `playwright.config.ts` (one comment)

- [ ] **Step 1:** Rewrite `.env.example`. First block, what `pnpm dev` needs: `API_PORT`, `WEB_PORT`, `BASE_PATH`, `SESSION_SECRET`, `COVE_DATA=memory`, `AUTH_MODE=dev`, `VITE_AUTH_MODE=dev`, `DEV_USER_EMAIL`, `DEV_USER_NAME`, `COVE_SUPERADMIN_EMAILS`. Second block, optional and commented out: `STORAGE_DIR`, `CHROMIUM_PATH`, `BROWSER_WS_ENDPOINT`, `LOG_LEVEL`, `EMBEDDINGS_*`, `QUICKML_ENDPOINT_KEY`, `QUICKML_LLM_URL`, `QUICKML_DAILY_LIMIT`, `DESKTOP_DOWNLOADS_DIR`, `DESKTOP_RELEASES_URL`. Drop `DATABASE_URL` and `CLERK_*`. Add one line saying Catalyst deploys read `APP_*` variables that `scripts/write-app-config.mjs` writes from `.secrets/app.json`. Every name must appear in a `process.env` / `import.meta.env` grep; check that each name in the file does.
- [ ] **Step 2:** README: rewrite "Run locally" (Node 24 + pnpm 12; `copy .env.example .env`; `pnpm install`; `pnpm run dev`; UI on :5173, API on :8080; data is in memory and resets when the API stops; Catalyst is for hosted runs, see Hosting URLs). Fix Commands (drop the `db` push line; env list built from Step 1), Stack (Catalyst Native Auth, Data Store, Stratus, SmartBrowz, QuickML; no Drizzle/Clerk/Postgres), "Where things live" (`lib/datastore/src/` for the tables and repos instead of `lib/db`), Architecture decisions ("Catalyst Native Auth cookies" instead of Clerk; drop the "can later move to Catalyst" line; thumbnails live in Stratus on Catalyst and in `.data/storage` locally), and the AI lines in the intro, Product and tagging bullets (built-in QuickML assistant with a daily limit, own Claude key replaces it, optional embeddings search; tags and categories still come from rules only). Fix "Final hosting" in User preferences (live on Catalyst). Change nothing else.
- [ ] **Step 3:** `playwright.config.ts` line 4: "so no Clerk login is needed" becomes "so no sign-in is needed".
- [ ] **Step 4:** Run `grep -nE "Clerk|clerk|Drizzle|drizzle|Postgres|DATABASE_URL|db:push|lib/db" README.md .env.example playwright.config.ts`. Expected: no hits.
- [ ] **Step 5:** Commit `README.md .env.example playwright.config.ts`: "docs: README and .env.example describe the Catalyst stack".

### Task 4: GLOSSARY.md and AGENTS.md

**Files:**
- Create: `GLOSSARY.md`
- Modify: `AGENTS.md` (Domain docs paragraph)

- [ ] **Step 1:** Load the `writing-for-agents` skill before touching `AGENTS.md`.
- [ ] **Step 2:** Create `GLOSSARY.md`: one short entry each for Dial, Group, Workspace, Inbox, Archive, Collection, Restore point, Vault, Spotlight, taken from the README's wording and the code (`dials.inbox`, `restore_points` in Stratus). A line for terms to avoid: say "dial" (not "bookmark" or "tile") in code and API names; the UI may say "link".
- [ ] **Step 3:** `AGENTS.md`: say that `GLOSSARY.md` exists at the repo root and that `docs/adr/` is created when the first decision is recorded. Do not create `docs/adr/`.
- [ ] **Step 4:** Commit `GLOSSARY.md AGENTS.md`: "docs: add GLOSSARY.md and point AGENTS.md at what exists".

### Task 5: CI runs the Node version AppSail runs

**Files:**
- Modify: `.github/workflows/tests.yml` (two `node-version: 22` lines)

- [ ] **Step 1:** Change both to `24`. Leave `desktop.yml` at 20.
- [ ] **Step 2:** Run `pnpm test` locally on Node 24 (already the local version). Expected: 339 pass.
- [ ] **Step 3:** Commit `.github/workflows/tests.yml`: "ci: test on Node 24, the version AppSail runs".

## Closing checks

- [ ] A fresh clone of the branch in the scratchpad: `git clone --branch chore/docs-and-dead-code <repo> <dir>`, `copy .env.example .env`, `pnpm install --frozen-lockfile`, `pnpm run dev`. Expected: `curl http://localhost:8080/api/healthz` answers 200 (find the real health path in `routes/health.ts`) and `http://localhost:5173` returns the app shell.
- [ ] The text grep from the Review Focus. Expected: hits only in the files the spec lists as left alone.

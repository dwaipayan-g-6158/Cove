# Cove

Cove is a private, invite-only bookmark home in the spirit of Speed Dial 2: a visual speed dial, a searchable Library, a Spotlight launcher, AI chat over your own links, plus a Windows/macOS desktop app and a Chrome extension.

## Run & Operate

- Workflows: `artifacts/cove: web` (React UI at `/`), `artifacts/api-server: API Server` (Express at `/api`), `artifacts/mockup-sandbox` (design canvas only).
- `pnpm run typecheck` — full typecheck; `pnpm --filter @workspace/cove exec tsc --noEmit -p .` for the UI only.
- `pnpm --filter @workspace/api-spec run codegen` — regenerate React Query hooks + Zod from `lib/api-spec/openapi.yaml` (run after every contract change).
- `pnpm --filter @workspace/db run push` — push Drizzle schema (dev only).
- Env/secrets: `DATABASE_URL`, `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `VITE_CLERK_PUBLISHABLE_KEY`, `SESSION_SECRET`, object storage (`DEFAULT_OBJECT_STORAGE_BUCKET_ID`, `PRIVATE_OBJECT_DIR`, `PUBLIC_OBJECT_SEARCH_PATHS`).
  - `COVE_SUPERADMIN_EMAILS` — comma-separated verified emails that get the hidden, view-only `/vault` (every view is audit-logged) and bypass invites.
  - `CHROMIUM_PATH` — optional; otherwise `chromium` on PATH is used for page screenshots.

## Stack

- pnpm workspaces, Node 24, TypeScript 5.9. UI: React + Vite, shadcn/ui, Tailwind, Iconify, Google Fonts, framer-motion, wouter.
- API: Express 5, Drizzle + Postgres, Zod (`zod/v4`), Orval codegen, esbuild bundle. Auth: Replit-managed Clerk.
- Thumbnails: puppeteer-core screenshots → object storage (served via `/api/thumbnails/:key` with an in-memory LRU).
- Desktop: Tauri v2 (Rust) in `desktop/`. Extension: plain MV3 (no build step) in `extension/`.

## Where things live

- API contract: `lib/api-spec/openapi.yaml` (source of truth). DB schema: `lib/db/src/schema/`.
- Server: `artifacts/api-server/src/routes/*` and `src/lib/*` (enrich, tagging, thumbnails, search, importers, snapshot/restore, ai).
- UI: `artifacts/cove/src/pages/*`, shared bits in `src/components/` and `src/lib/cove.ts` (accents, backgrounds, fonts).
- Desktop shell: `desktop/src-tauri/src/lib.rs`, launcher/offline page `desktop/ui/index.html`, icon source `desktop/app-icon.png`.
- Extension: `extension/` (new tab, popup, options, Focus Mode in `background.js`).
- Installer CI: `.github/workflows/desktop.yml`.

## Architecture decisions

- Web UI uses Clerk cookies only (never `setAuthTokenGetter`). Extension and desktop integrations use personal `cove_…` Bearer tokens (stored hashed) created in Settings → Extension & tokens.
- The desktop app does not bundle the UI: its windows load the hosted Cove (`COVE_APP_URL` baked in at build, or entered on first launch and saved to `cove.json`). Desktop commands are granted to that origin at runtime, so the server can move without rebuilding.
- CORS reflects the request origin (needed for the extension, which has no host permissions).
- Data access stays behind route/lib functions so the API can later move to Zoho Catalyst AppSail (external Postgres or Catalyst Data Store).
- Thumbnails are never deleted (restore points reference them).
- Workspaces: each has its own groups and wallpaper; the active one is stored in prefs. Home, MoveDialog and the extension new tab show only the active workspace; Library, collections, search and the assistant stay global. Deleting a workspace drops its empty groups and moves the rest to the next workspace.
- Inbox = `dials.inbox`. Archive = inbox false and no group (Library only). Filing into a group clears inbox.
- Link deletes in the web app are deferred 8s with an Undo toast (`lib/undo.ts`); group deletes still confirm.

## Product

- Speed dial with groups (password-locked groups, public share links), Library with smart filters/pills/tags/views, Spotlight (Ctrl/Cmd+K in app, global shortcut in desktop), Rediscover, Library Health (link checks), Collections, restore points.
- Inbox (read later), notes on links (hover, Spotlight, assistant), workspaces with time-of-day auto switch, duplicate finder with merge (Health page), thumbnail editor (site icon, page capture, image URL, upload), density presets, keyboard shortcuts (`?` lists them), paste or drop a link to save, drag tiles onto group tabs, open a group in tabs, first-run welcome.
- Speed Dial 2 `.json` and browser `bookmarks.html` import with link validation and auto tags/category/screenshots (tags and categories come from rules only; no external AI service). Saving a link asks only for URL + title.
- AI chat uses the user's own Claude (Anthropic) key; it is the only AI feature. Focus Mode is enforced by the extension.

## User preferences

- Owner: Giri (Principal Enterprise Architect). Look: calm, minimal, Raycast/Arc feel. Use shadcn, Iconify, Google Fonts.
- Requesty was removed on request (2026-11-28): no Requesty tagging or chat provider. Don't re-add it.
- Invite-only; libraries are private. Superadmin is view-only and every access is logged.
- Final hosting: Zoho Catalyst (AppSail for the Node API); build and validate on Replit first. Mobile is phase 2; widgets deferred.

## Gotchas

- The cartographer Vite plugin breaks explicit JSX generics (`<Comp<T>>`); avoid them.
- `.gitignore` ignores every `dist` folder, which is why the desktop launcher page lives in `desktop/ui`.
- Rust checks on Replit: `nix-shell -p cargo rustc pkg-config webkitgtk_4_1 gtk3 libsoup_3 openssl glib cairo pango gdk-pixbuf atk librsvg xdotool --run "cargo check"` in `desktop/src-tauri` (needs `CARGO_RESOLVER_INCOMPATIBLE_RUST_VERSIONS=fallback`). Delete `target/` afterwards (~800 MB).
- Installers are built only by GitHub Actions (Run workflow, or push a `desktop-v*` tag for a draft release). Set the repo variable `COVE_APP_URL` first. Builds are unsigned.
- Google sign-in inside the desktop webview may be blocked by Google; email + password works there.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

# Cove

Cove is a private bookmark home for Zoho (free for @zohocorp.com addresses) in the spirit of Speed Dial 2: a visual speed dial, a searchable Library, a Spotlight launcher, AI chat over your own links, plus a Windows/macOS desktop app and a Chrome extension.

Privacy: the browser extension's privacy policy is in [PRIVACY.md](PRIVACY.md).

## Run & Operate

## Run locally (Windows / macOS / Linux)

1. Node 24 + pnpm, and a Postgres database.
2. `copy .env.example .env` and fill it in (Postgres URL, Clerk keys, `SESSION_SECRET`).
3. `pnpm install`
4. `pnpm run db:push` (creates tables)
5. `pnpm run dev` → UI on http://localhost:5173, API on http://localhost:8080 (`/api` is proxied by Vite).

## Commands

- `pnpm run typecheck` — full typecheck; `pnpm --filter @workspace/cove exec tsc --noEmit -p .` for the UI only.
- `pnpm --filter @workspace/api-spec run codegen` — regenerate React Query hooks + Zod from `lib/api-spec/openapi.yaml` (run after every contract change).
- `pnpm --filter @workspace/db run push` — push Drizzle schema (dev only).
- Env/secrets: `DATABASE_URL`, `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `VITE_CLERK_PUBLISHABLE_KEY`, `SESSION_SECRET`, `API_PORT`, `WEB_PORT`, optional `STORAGE_DIR` (local thumbnail folder, default `.data/storage`).
  - `COVE_SUPERADMIN_EMAILS` — comma-separated verified emails that get the hidden, view-only `/vault`. Browsing the people list and viewing the audit log are recorded there; opening a person's library or the flat list of every user's bookmarks is not (2026-12-16, owner's call).
  - `CHROMIUM_PATH` — optional; otherwise Chrome/Edge (Windows) or `chromium` on PATH is used for page screenshots.

## Stack

- pnpm workspaces, Node 24, TypeScript 5.9. UI: React + Vite, shadcn/ui, Tailwind, Iconify, Google Fonts, framer-motion, wouter.
- API: Express 5, Drizzle + Postgres, Zod (`zod/v4`), Orval codegen, esbuild bundle. Auth: Clerk.
- Thumbnails: puppeteer-core screenshots → local disk storage (served via `/api/thumbnails/:key` with an in-memory LRU).
- Desktop: Tauri v2 (Rust) in `desktop/`. Extension: plain MV3 (no build step) in `extension/`.

## Where things live

- API contract: `lib/api-spec/openapi.yaml` (source of truth). DB schema: `lib/db/src/schema/`.
- Server: `artifacts/api-server/src/routes/*` and `src/lib/*` (enrich, tagging, thumbnails, search, importers, snapshot/restore, ai).
- UI: `artifacts/cove/src/pages/*`, shared bits in `src/components/` and `src/lib/cove.ts` (accents, backgrounds, fonts).
- Desktop shell: `desktop/src-tauri/src/lib.rs` (tray, global shortcut, windows), `src/browser.rs` (detects the focused browser), `src/bridge.rs` (local link for "Connect to tray app"), launcher/offline page `desktop/ui/index.html`, shortcut recorder `desktop/ui/shortcut.html`, connect approval `desktop/ui/connect.html`, icon source `desktop/app-icon.png`.
- Extension: `extension/` (new tab, popup, options, Focus Mode in `background.js`).
- Installer CI: `.github/workflows/desktop.yml`.

## Architecture decisions

- Web UI uses Clerk cookies only (never `setAuthTokenGetter`). Extension and desktop integrations use personal `cove_…` Bearer tokens (stored hashed) created in Settings → Extension & tokens.
- The desktop app does not bundle the UI: its windows load the hosted Cove (`COVE_APP_URL` baked in at build, or entered on first launch and saved to `cove.json`). Desktop commands are granted to that origin at runtime, so the server can move without rebuilding.
- The desktop app always starts in the tray (menu bar on macOS; the Dock icon only appears while the main window is open). Only first run, with no server configured, shows the window. Spotlight is preloaded hidden so the shortcut opens it instantly.
- Search and Jump opens links in the browser that was in front when the shortcut was pressed (Windows: foreground window's exe; macOS: frontmost bundle id), as a new tab in that window. Non-browser apps fall back to the default browser. Links clicked in the main window always use the default browser.
- Left-clicking the tray icon toggles Spotlight (right-click for the menu, including Open Cove). A click within 300ms of Spotlight hiding on blur is ignored, so clicking the icon again closes it instead of reopening it. Opened from the tray, links go to the default browser (the taskbar, not a browser, was in front).
- **Connect to tray app** (Settings → Spotlight & desktop): the tray app answers on `127.0.0.1:47615` (or 47616/47617) via `desktop/src-tauri/src/bridge.rs`. Cove in a browser polls `GET /status` for Connected / Not connected and calls `POST /connect`. The server is always the browser's `Origin` header (never the body), the `Host` must be loopback (blocks DNS rebinding), and the user must click Connect in the bundled `desktop/ui/connect.html` window. A declined site can't ask again for 60s. Safari may block page → localhost requests; Chrome, Edge and Firefox work.
- **Desktop app downloads**: put the installers from the desktop workflow (`.exe`, `.msi`, `.dmg`) in `.data/downloads` (or `DESKTOP_DOWNLOADS_DIR`). `GET /api/desktop/downloads` lists the newest of each type and Settings shows download links (public, no sign-in, only those file types). Optional `DESKTOP_RELEASES_URL` adds an "All releases" link.
- **Spotlight** (`artifacts/cove/src/components/spotlight/`): one panel used by Ctrl/Cmd+K in the app and by the tray window (`/spotlight`). Rows are one line with a preview pane for the selected link; `Ctrl+.` (or Shift+Enter) opens actions (copy link/Markdown, edit, pin, hide site); `Ctrl+Enter` copies the link; Alt+1–9 (Ctrl+1–9 in the desktop app) opens the nth result; `>` commands, `#tag`, `@group`, Tab completes `site:`/`tag:`/`group:`/`year:`; Esc clears, then closes. The tray window resizes to fit the panel (`resize_spotlight`) and resets each time it's shown.
- The global shortcut is recorded by pressing keys (tray → Change shortcut…, or Settings → Spotlight & desktop). It is unregistered while a recorder has focus so the current combo can be re-recorded; it must include Ctrl/Alt/Cmd (or be an F-key).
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
- Open to @zohocorp.com addresses (plus the dwaipayan.g@zohotest.com test account), no invites; libraries are private. Superadmin is view-only; browsing the people list is logged, but opening a library or the flat bookmark list is not.
- Final hosting: Zoho Catalyst (AppSail for the Node API); build and validate locally first. Mobile is phase 2; widgets deferred.

## Hosting URLs

| Environment | URL |
|---|---|
| Development | https://cove-50048971132.development.catalystappsail.in |
| Production | https://cove.catalystappsail.in |

Test on Development first; promote to Production only after confirmation. Each environment's `APP_HOST` must match its URL (no scheme), e.g. `node scripts/write-app-config.mjs cove-50048971132.development.catalystappsail.in`.

## Gotchas

- The cartographer Vite plugin breaks explicit JSX generics (`<Comp<T>>`); avoid them.
- `.gitignore` ignores every `dist` folder, which is why the desktop launcher page lives in `desktop/ui`.
- Rust checks on Linux: `nix-shell -p cargo rustc pkg-config webkitgtk_4_1 gtk3 libsoup_3 openssl glib cairo pango gdk-pixbuf atk librsvg xdotool --run "cargo check"` in `desktop/src-tauri` (needs `CARGO_RESOLVER_INCOMPATIBLE_RUST_VERSIONS=fallback`). Delete `target/` afterwards (~800 MB).
- Rust checks on Windows: `cargo clippy -- -D warnings` and `cargo test --lib` in `desktop/src-tauri`. macOS-only code (`objc2-app-kit`, activation policy) can't be cross-checked from Windows (needs Xcode's `cc`); the macOS job in the desktop workflow compiles it.
- Installers are built only by GitHub Actions (Run workflow, or push a `desktop-v*` tag for a draft release). Set the repo variable `COVE_APP_URL` first. Builds are unsigned.
- Google sign-in inside the desktop webview may be blocked by Google; email + password works there.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

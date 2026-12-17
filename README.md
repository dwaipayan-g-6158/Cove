# Cove

Cove is a private bookmark home for Zoho (free for @zohocorp.com addresses) in the spirit of Speed Dial 2: a visual speed dial, a searchable Library, a Spotlight launcher, AI chat over your own links, plus a Windows/macOS desktop app and a Chrome extension.

Privacy: the browser extension's privacy policy is in [PRIVACY.md](PRIVACY.md).

## Run & Operate

## Run locally (Windows / macOS / Linux)

1. Node 24 and pnpm 12.
2. `copy .env.example .env` (`cp` on macOS/Linux). The defaults sign you in as a local dev user (`AUTH_MODE=dev`) and keep all data in memory (`COVE_DATA=memory`), so nothing needs provisioning and everything is lost when the API stops. Both are refused when `NODE_ENV=production`.
3. `pnpm install`
4. `pnpm run dev` → UI on http://localhost:5173, API on http://localhost:8080 (`/api` is proxied by Vite).

The hosted app runs on Zoho Catalyst instead (Native Auth, Data Store, Stratus); see Hosting URLs.

## Commands

- `pnpm run typecheck` — full typecheck; `pnpm --filter @workspace/cove exec tsc --noEmit -p .` for the UI only.
- `pnpm --filter @workspace/api-spec run codegen` — regenerate React Query hooks + Zod from `lib/api-spec/openapi.yaml` (run after every contract change).
- Env: `API_PORT`, `WEB_PORT`, `SESSION_SECRET`, `AUTH_MODE`, `VITE_AUTH_MODE`, `DEV_USER_EMAIL`, `COVE_DATA`; `.env.example` lists the variables you may set locally. A Catalyst deploy replaces all runtime env vars with `artifacts/api-server/app-config.json`, which `scripts/write-app-config.mjs` writes from `.secrets/app.json` and `.secrets/self-client.json` (both gitignored).
  - `COVE_SUPERADMIN_EMAILS` — comma-separated verified emails that get the hidden, view-only `/vault`. Browsing the people list and viewing the audit log are recorded there; opening a person's library or the flat list of every user's bookmarks is not (2026-12-16, owner's call).
  - `CHROMIUM_PATH` — optional; otherwise Chrome/Edge (Windows) or `chromium` on PATH is used for page screenshots.

## Stack

- pnpm workspaces, Node 24, TypeScript 5.9. UI: React + Vite, shadcn/ui, Tailwind, Iconify, Google Fonts, framer-motion, wouter.
- API: Express 5, Zod (`zod/v4`), Orval codegen, esbuild bundle. Zoho Catalyst services: Native Auth (sign-in), Data Store (all tables, behind `lib/datastore`), Stratus (object storage), SmartBrowz (remote browser for page capture), QuickML (built-in assistant).
- Thumbnails: puppeteer-core screenshots (local Chrome, or SmartBrowz when `BROWSER_WS_ENDPOINT` is set) → Stratus (in memory with the in-memory store), served via `/api/thumbnails/:key` with an in-memory LRU.
- Desktop: Tauri v2 (Rust) in `desktop/`. Extension: plain MV3 (no build step) in `extension/`.

## Where things live

- API contract: `lib/api-spec/openapi.yaml` (source of truth). Data Store tables and repos: `lib/datastore/src/` (`tables.ts`, `repo/*`; `memory.ts` is the in-memory backend).
- Server: `artifacts/api-server/src/routes/*` and `src/lib/*` (enrich, tagging, thumbnails, search, importers, snapshot/restore, ai).
- UI: `artifacts/cove/src/pages/*`, shared bits in `src/components/` and `src/lib/cove.ts` (accents, backgrounds, fonts).
- Desktop shell: `desktop/src-tauri/src/lib.rs` (tray, global shortcut, windows), `src/browser.rs` (detects the focused browser), `src/bridge.rs` (local link for "Connect to tray app"), launcher/offline page `desktop/ui/index.html`, shortcut recorder `desktop/ui/shortcut.html`, connect approval `desktop/ui/connect.html`, icon source `desktop/app-icon.png`.
- Extension: `extension/` (new tab, popup, options, Focus Mode in `background.js`).
- Installer CI: `.github/workflows/desktop.yml`.

## Architecture decisions

- Web UI uses Cove's own session cookie (`__Host-cove_session`, issued after a verified Catalyst sign-in) only (never `setAuthTokenGetter`). Extension and desktop integrations use personal `cove_…` Bearer tokens (stored hashed) created in Settings → Extension & tokens.
- The desktop app does not bundle the UI: its windows load the hosted Cove (`COVE_APP_URL` baked in at build, or entered on first launch and saved to `cove.json`). Desktop commands are granted to that origin at runtime, so the server can move without rebuilding.
- The desktop app always starts in the tray (menu bar on macOS; the Dock icon only appears while the main window is open). Only first run, with no server configured, shows the window. Spotlight is preloaded hidden so the shortcut opens it instantly.
- Search and Jump opens links in the browser that was in front when the shortcut was pressed (Windows: foreground window's exe; macOS: frontmost bundle id), as a new tab in that window. Non-browser apps fall back to the default browser. Links clicked in the main window always use the default browser.
- Left-clicking the tray icon toggles Spotlight (right-click for the menu, including Open Cove). A click within 300ms of Spotlight hiding on blur is ignored, so clicking the icon again closes it instead of reopening it. Opened from the tray, links go to the default browser (the taskbar, not a browser, was in front).
- **Connect to tray app** (Settings → Spotlight & desktop): the tray app answers on `127.0.0.1:47615` (or 47616/47617) via `desktop/src-tauri/src/bridge.rs`. Cove in a browser polls `GET /status` for Connected / Not connected and calls `POST /connect`. The server is always the browser's `Origin` header (never the body), the `Host` must be loopback (blocks DNS rebinding), and the user must click Connect in the bundled `desktop/ui/connect.html` window. A declined site can't ask again for 60s. Safari may block page → localhost requests; Chrome, Edge and Firefox work.
- **Desktop app downloads**: put the installers from the desktop workflow (`.exe`, `.msi`, `.dmg`) in `.data/downloads` (or `DESKTOP_DOWNLOADS_DIR`). `GET /api/desktop/downloads` lists the newest of each type and Settings shows download links (public, no sign-in, only those file types). Optional `DESKTOP_RELEASES_URL` adds an "All releases" link.
- **Spotlight** (`artifacts/cove/src/components/spotlight/`): one panel used by Ctrl/Cmd+K in the app and by the tray window (`/spotlight`). Rows are one line with a preview pane for the selected link; `Ctrl+.` (or Shift+Enter) opens actions (copy link/Markdown, edit, pin, hide site); `Ctrl+Enter` copies the link; Alt+1–9 (Ctrl+1–9 in the desktop app) opens the nth result; `>` commands, `#tag`, `@group`, Tab completes `site:`/`tag:`/`group:`/`year:`; Esc clears, then closes. The tray window resizes to fit the panel (`resize_spotlight`) and resets each time it's shown.
- The global shortcut is recorded by pressing keys (tray → Change shortcut…, or Settings → Spotlight & desktop). It is unregistered while a recorder has focus so the current combo can be re-recorded; it must include Ctrl/Alt/Cmd (or be an F-key).
- CORS reflects the request origin (needed for the extension, which has no host permissions).
- Data access stays behind `lib/datastore`'s `Store` interface: `CatalystStore` in production, `MemoryStore` for local runs and CI (`COVE_DATA=memory`).
- Thumbnails are never deleted (restore points reference them).
- Workspaces: each has its own groups and wallpaper; the active one is stored in prefs. Home, MoveDialog and the extension new tab show only the active workspace; Library, collections, search and the assistant stay global. Deleting a workspace drops its empty groups and moves the rest to the next workspace.
- Inbox = `dials.inbox`. Archive = inbox false and no group (Library only). Filing into a group clears inbox.
- Link deletes in the web app are deferred 8s with an Undo toast (`lib/undo.ts`); group deletes still confirm.
- Pages load on demand. `artifacts/cove/src/lib/lazy-pages.ts` lists them (one `remembered(import(...))` per page module, plus an export per page); Home, `/spotlight`, the public pages, Recover and Not found stay in the entry script, and a test fails if any file imports a lazy page statically. Once the signed-in app is idle it fetches every lazy page, and, once the worker is in charge of the page (it waits up to 10 s), asks again for the entry script and styles the page loaded before the worker took over (a first visit), so the worker (which caches `/assets/*` only after a request passes through it) has them all after one visit, and a prefetched page opens without the loading state. It stands down when the browser asks to save data. This is tested in Chromium only; Firefox and Safari are not tested. A new page needs its source, its export, its `<Route>` in `App.tsx` and its name in `lazy-pages.test.ts`'s guard. A page whose script is gone (a tab opened before a deploy) reloads the tab once a minute and not while offline (`lib/chunk-recovery.ts`); after that the error page's Try again reloads. Offline, the signed-in pages still need `/api/me`, so what the cache buys today is the scripts, not a rendered app.
- Offline is read-only. While you are signed in, the app keeps a copy of what it last loaded in the browser (IndexedDB `cove-offline`; `lib/offline-cache.ts` holds the allow-list of queries, `lib/offline-mode.ts` the logic). When a request fails because the server cannot be reached, the app opens on that copy, shows a banner, refuses changes ("Changes can't be saved") without queuing them, and checks `/api/healthz` every 5 s until the server answers. Never copied: the Vault, API tokens, the assistant, typed search terms, one link's own record (the edit drawer needs a connection), the links of a group the copy knows is locked, and anything fetched with a group unlock token. The copy belongs to one person (the `/api/me` email): it is deleted on sign-out, on a 401 from `/api/me`, and when a group's password is set or removed, a different person's session never gets it, and an entry older than 7 days is dropped. Anyone with the browser profile can read the copy while it exists, and a second open tab that has not heard yet about a lock or a sign-out can save over the deletion until it does. The Lucide icons are bundled (`lib/icon-subset.ts`, `virtual:cove-icons`) so they draw offline; the browser logos on the onboarding page still come from Iconify. Tests: `e2e/pwa.spec.ts` (production build) and `e2e/icons.spec.ts`.

## Product

- Speed dial with groups (password-locked groups, public share links), Library with smart filters/pills/tags/views, Spotlight (Ctrl/Cmd+K in app, global shortcut in desktop), Rediscover, Library Health (link checks), Collections, restore points.
- Inbox (read later), notes on links (hover, Spotlight, assistant), workspaces with time-of-day auto switch, duplicate finder with merge (Health page), thumbnail editor (site icon, page capture, image URL, upload), density presets, keyboard shortcuts (`?` lists them), paste or drop a link to save, drag tiles onto group tabs, open a group in tabs, first-run welcome.
- Speed Dial 2 `.json` and browser `bookmarks.html` import with link validation and auto tags/category/screenshots (tags and categories come from rules only; no external AI service). Saving a link asks only for URL + title.
- AI chat over your links: the built-in Catalyst QuickML assistant answers with a per-user daily limit (50 by default; `QUICKML_DAILY_LIMIT` changes it where the API is started with that variable, and the deploy script does not set it); a Claude (Anthropic) key added in Settings → AI replaces it, with no limit. Optional embeddings search (`EMBEDDINGS_API_KEY`) adds meaning-based matching. Focus Mode is enforced by the extension.

## User preferences

- Owner: Giri (Principal Enterprise Architect). Look: calm, minimal, Raycast/Arc feel. Use shadcn, Iconify, Google Fonts.
- Requesty was removed on request (2026-11-28): no Requesty tagging or chat provider. Don't re-add it.
- Open to @zohocorp.com addresses (plus the dwaipayan.g@zohotest.com test account), no invites; libraries are private. Superadmin is view-only; browsing the people list is logged, but opening a library or the flat bookmark list is not.
- Hosting: Zoho Catalyst (AppSail serves the API and the built UI); verify on Development before Production. Mobile is phase 2; widgets deferred.

## Hosting URLs

| Environment | URL |
|---|---|
| Development | https://mycove.development.catalystappsail.in |
| Production | https://mycove.catalystappsail.in |

Test on Development first; promote to Production only after confirmation. Each environment's `APP_HOST` must match its URL (no scheme), e.g. `node scripts/write-app-config.mjs mycove.development.catalystappsail.in`.

The address is the AppSail service's own URL (service name `cove`), renamed in the Console: AppSail, the service, **Edit AppSail URL**, once per environment. Production was enabled on 2026-12-17; its variables are set in the Production console's AppSail Configuration (a deploy from `app-config.json` reaches Development only). The nightly `cove_health_sweep` cron has the host in its webhook URL, so a rename means editing it in Development and promoting Job Scheduling; Production's console cannot edit crons.

## Gotchas

- The cartographer Vite plugin breaks explicit JSX generics (`<Comp<T>>`); avoid them.
- `.gitignore` ignores every `dist` folder, which is why the desktop launcher page lives in `desktop/ui`.
- Rust checks on Linux: `nix-shell -p cargo rustc pkg-config webkitgtk_4_1 gtk3 libsoup_3 openssl glib cairo pango gdk-pixbuf atk librsvg xdotool --run "cargo check"` in `desktop/src-tauri` (needs `CARGO_RESOLVER_INCOMPATIBLE_RUST_VERSIONS=fallback`). Delete `target/` afterwards (~800 MB).
- Rust checks on Windows: `cargo clippy -- -D warnings` and `cargo test --lib` in `desktop/src-tauri`. macOS-only code (`objc2-app-kit`, activation policy) can't be cross-checked from Windows (needs Xcode's `cc`); the macOS job in the desktop workflow compiles it.
- Installers are built only by GitHub Actions (Run workflow, or push a `desktop-v*` tag for a draft release). Set the repo variable `COVE_APP_URL` first. Builds are unsigned.
- Google sign-in inside the desktop webview may be blocked by Google; email + password works there.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

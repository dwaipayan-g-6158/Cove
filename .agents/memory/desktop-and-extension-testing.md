---
name: Desktop and extension testing (Linux)
description: How to compile-check the Tauri shell and run the MV3 extension headless in this container.
---

- Tauri CLI's native binding needs liblzma: run it with `LD_LIBRARY_PATH=$(dirname $(ls /nix/store/*/lib/liblzma.so.5 | head -1))`. `tauri icon` also emits android/ios folders; delete them.
- `cargo check` works under nix-shell with the GTK/WebKit packages listed in README.md; first run ~90s, target dir ~800 MB, so delete it after.
- Headless extension test with puppeteer-core + system chromium: use `--load-extension` with `ignoreDefaultArgs: ["--disable-extensions"]`. Do NOT use puppeteer's `enableExtensions`/pipe (Extensions.loadUnpacked unavailable) and do NOT attach to the MV3 service worker (it closes mid-load); drive chrome.* APIs from an extension page instead.
- Extension shows "Can't reach your Cove" against the Vite dev server (`:5173`) while `:8080` works: Vite's own CORS check only allows localhost origins and rejects the `chrome-extension://` preflight before proxying `/api`. Fixed with `server.cors: false` in `artifacts/cove/vite.config.ts` so the API server's CORS applies. curl/PowerShell won't reproduce it (no CORS enforcement); read the browser console of an extension page instead. Local addresses must be `http://` (`normalizeOrigin()` in `extension/lib/api.js` now defaults local hosts to http).

- Extension e2e lives in `e2e/extension.spec.ts` (runs in CI's e2e-layout job). Run locally with the API up in `AUTH_MODE=dev`: `pnpm exec playwright test e2e/extension.spec.ts --project=chromium` (`COVE_API` overrides `http://localhost:8080`). It uses Playwright's `launchPersistentContext` with `channel: "chromium"` + `--load-extension` (headless works with the full Chromium build), reads the extension id from the MV3 service worker URL, and drives `chrome.*` from extension pages. Any non-`cove_` token is accepted as the dev user in dev mode; a `cove_invalid…` token exercises the "token no longer works" path. It seeds its own `E2E <run>` group + Inbox link and deletes them in afterAll. Popup tests fake the active tab by overriding `chrome.tabs.query` via `addInitScript`. Tiles are `#grid a.dial` (skeletons are `div.dial`). A fresh install opens `options.html` on its own (onInstalled); close it in setup or it hijacks a tab mid-navigation (flaky "navigation interrupted"). `pnpm run brand` needs `PLAYWRIGHT_DIR` pointing at a folder with the `playwright` package; its only diff is esbuild's path comments, so revert `cove-ui.js` if nothing else changed.

**Why:** each of these cost several attempts to discover.
**How to apply:** any time the desktop shell or extension changes and needs verification here.

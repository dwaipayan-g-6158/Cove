---
name: Desktop and extension testing on Replit
description: How to compile-check the Tauri shell and run the MV3 extension headless in this container.
---

- Tauri CLI's native binding needs liblzma: run it with `LD_LIBRARY_PATH=$(dirname $(ls /nix/store/*/lib/liblzma.so.5 | head -1))`. `tauri icon` also emits android/ios folders; delete them.
- `cargo check` works under nix-shell with the GTK/WebKit packages listed in replit.md; first run ~90s, target dir ~800 MB, so delete it after.
- Headless extension test with puppeteer-core + system chromium: use `--load-extension` with `ignoreDefaultArgs: ["--disable-extensions"]`. Do NOT use puppeteer's `enableExtensions`/pipe (Extensions.loadUnpacked unavailable) and do NOT attach to the MV3 service worker (it closes mid-load); drive chrome.* APIs from an extension page instead.

**Why:** each of these cost several attempts to discover.
**How to apply:** any time the desktop shell or extension changes and needs verification here.

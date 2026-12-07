# Repairing a published desktop/extension release

If a published GitHub release ships with wrong files (e.g. installers built with
the wrong version number), do NOT move or re-create the published tag.

Instead:

1. Fix the version files on `main` first (`desktop/src-tauri/tauri.conf.json`,
   `desktop/src-tauri/Cargo.toml` + `Cargo.lock`, `desktop/package.json` +
   `package-lock.json`, `extension/manifest.json`).
2. GitHub → **Actions → Desktop & extension → Run workflow**, branch `main`,
   and enter the release's tag (e.g. `desktop-v1.2.0`) in **release_tag**.
3. The workflow's "Check versions" job fails fast if any version file doesn't
   match the tag. Otherwise it rebuilds the installers + extension zips and
   uploads them into that existing release, replacing same-named files. The
   release stays published.
4. Old files with different names (e.g. `Cove_1.0.0_…`) are NOT removed
   automatically — delete them on the release's edit page and click
   **Update release** (clicking the delete icon only marks them).
5. Verify: `releases/latest/download/cove-extension.zip` returns 200 and its
   `manifest.json` version matches; installer file versions match the tag.

Notes:
- A normal `desktop-v*` tag push creates a **draft** release; it must be
  published by hand before `releases/latest/download/...` links work.
- `cove-extension.zip` (stable name) is what Cove's Settings and onboarding
  link to via `EXTENSION_DOWNLOAD_URL` in `artifacts/cove/src/lib/links.ts`.
- The GitHub CLI isn't installed locally; publishing/editing releases was done
  through Playwright in a browser already signed in to GitHub.

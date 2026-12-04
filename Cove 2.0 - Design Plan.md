# Cove 2.0 — Themes + Identity Redesign

## Status: approved and built
- **Decisions:** Haven logo · all 8 themes + Custom · layout restyle (greeting header, pill group tabs, phone bottom bar + add button) · text-free "minimal" tile pictures.
- **Source of truth:** `artifacts/cove/src/lib/themes.ts` (tokens, icon palettes, Haven SVG) and `artifacts/cove/src/lib/thumbs.ts` (minimal tile pictures).
- **Brand assets:** `pnpm brand` (or `node scripts/brand/build-brand.mjs`, needs Playwright) regenerates `extension/lib/cove-ui.js`, extension icons, desktop icons (png/ico/icns) and web touch icons.
- **New settings:** `themeId`, `themeSeed`, `themeSchedule`, `darkStart`, `darkEnd`, `autoContrast`, `matchIcon`, `thumbStyle` (`minimal` | `soft` | `picture`); `workspaces.theme_id`. `accent` now defaults to `"theme"`; old non-default accents stay as overrides.
- **QA screenshots of the built app:** `artifacts/mockup-sandbox/screenshots/cove-2.0-built/`.

---

Original plan follows.

Mockups: `artifacts/mockup-sandbox/src/components/mockups/cove-redesign/`
Screenshots: `artifacts/mockup-sandbox/screenshots/cove-2.0/` (current app: `screenshots/current/`)

Live preview: `cd artifacts/mockup-sandbox && set PORT=5199&& set BASE_PATH=/&& npx vite dev`, then open:
- `/preview/cove-redesign/01-brand-identity`
- `/preview/cove-redesign/02-theme-gallery`
- `/preview/cove-redesign/03-home-redesign?theme=aurora&mode=dark` (any theme id, `light|dark`)
- `/preview/cove-redesign/04-theme-picker` (interactive — click themes, seed, toggles)
- `/preview/cove-redesign/05-surfaces`

## 1. Identity
- **Mark (recommended: A · Haven):** a sheltering arc with a pearl in it. It reads as a "c" at 16px. Alternatives: B · Tideline (bookmark + tide) and C · Inlet (disc with a bay).
- **Wordmark:** lowercase `cove`, Geist Semibold, −6% tracking.
- **Palette:** Deep Lagoon `#0B4A5A`, Lagoon `#1E8F93`, Pearl `#FFB088`, Harbor Ink `#0D2930`.
- **Icon set:** Apple Default/Dark/Tinted/Clear, Android adaptive + monochrome (themed), plus per-theme icons.
- **Assets to regenerate:** `public/logo.svg`, `public/favicon.svg`, `extension/icons/*`, `desktop/src-tauri/icons/*` (via `tauri icon`), and the PWA manifest icons.

## 2. Themes feature
- **8 curated themes, each with light and dark:** Lagoon (default), Paper, Graphite, Bloom (Material 3), Aurora, Sakura, Grove, High Contrast.
- **Custom:** generates a full theme from one seed hue.
- **What a theme sets:** surface/ink/muted/line, primary/accent, the wallpaper wash, radius, and the display font.
- **Settings → Appearance:** theme grid, Light/Dark/Auto, scheduled dark (sunset→sunrise), wallpaper wash slider, "Match app icon to theme", theme per workspace, and automatic High Contrast when the OS asks for more contrast.
- **Quick switcher:** a sun/moon button in the sidebar and the `T` key. Spotlight also gets "Theme: switch to …" commands.

## 3. Implementation (after approval)
1. **DB/API:** add `settings.themeId` (string, default `lagoon`), `themeSeed` (int, nullable), `themeSchedule` (bool), `matchIcon` (bool) and `workspaces.themeId` (nullable). Then update `openapi.yaml` and regenerate the client and zod types. Existing `accent`/background fields stay as overrides, so this is backward compatible.
2. **Web:** a new `src/lib/themes.ts` with the token sets and `themeFromSeed`. `AppearanceProvider` writes CSS variables to `:root` (it does this for accent today). Move the `index.css` tokens to `[data-theme=…]` blocks. Replace `CoveMark` with an SVG component that can take theme colours. Restyle the shell, home, and settings pages to the new layout.
3. **Extension:** popup and new-tab read `themeId` from `/api/settings` and apply the same variables. Add the new icons.
4. **Desktop/PWA:** new icon set. A dynamic favicon follows the theme when `matchIcon` is on.
5. **QA:** Playwright visual pass for every theme × mode, contrast checks (AA minimum, AAA for High Contrast), typecheck and build.

## Open decisions for you
- Logo concept: **A** (recommended), B or C?
- Keep all 8 themes, or cut some for v1?
- Apply the layout restyle too (greeting header, pill groups, mobile bottom bar), or themes + logo only?

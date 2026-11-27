# Cove — v1 product spec (decisions locked with Giri, Nov 27 2026)

Cove is a desktop (Windows + Mac) bookmark/speed-dial app inspired end-to-end by Speed Dial 2
(https://www.speeddial2.com/changelog), plus a global Spotlight launcher, AI, and library intelligence.
Final production hosting: Zoho Catalyst (AppSail for the Node API). Build and validate on Replit first.

## Decisions
| Topic | Decision |
|---|---|
| Sign-up | Invite-only at launch (invite codes / invite links issued by users or superadmin) |
| Libraries | Private per user; each user has full control of their own Cove (settings, data, restore points) |
| Superadmin | Hidden account (never listed in UI, seeded from a server secret). View-only access to every user's library. Every access is written to an audit log. Privacy policy must disclose admin access (India DPDP Act, GDPR) |
| AI | Platform Requesty key (server secret) funds auto-tagging/categorizing. AI chat uses each user's own key: Anthropic Claude key or Requesty key (BYOK), stored encrypted server-side. No user key = chat disabled, tagging still works |
| Browser extension | Companion Chrome/Edge extension (MV3) in v1: new-tab page = Cove dial, right-click "Save to Cove", save-current-page shortcut, Focus Mode blocking, switch-to-open-tab |
| SpeedDial extras in v1 | Password-protected groups, shareable group links, Focus Mode site blocking. (Widgets deferred) |
| Installers | Tauri v2 shell; GitHub Actions (tauri-action) builds Windows .msi/.exe and macOS .dmg. Apple Developer signing optional later |
| Visual direction | Calm and minimal: Raycast/Arc feel, glassy panels, soft color, lots of space. shadcn/ui + Tailwind + Iconify (Lucide / Material Symbols) + Google Fonts |
| Sign-in | Email + password and Google |
| Mobile app | Phase 2 |

## Architecture
- One codebase: React + TypeScript web UI, Node.js API, Postgres (dev). Keep data access behind a repository layer so it can be ported to Catalyst Data Store (ZCQL) or kept on external Postgres when moving to Catalyst AppSail.
- Tauri v2 desktop shell wraps the same UI. Plugins: global-shortcut (Spotlight), opener (hand URL to default browser -> new tab in last-focused window), tray, autostart, local cache of library for instant/offline Spotlight.
- Spotlight: Ctrl+Space / Option+Space (configurable). Borderless floating window, fuzzy + natural-language ranked matches, up/down to navigate, Enter opens, Esc closes.
- Thumbnails: og:image / site preview first, fallback to real screenshot via headless Chromium (server), favicon/logo fallback. Bulk "reload thumbnails".
- Only URL + Title are asked on save. Thumbnail, tags, pills, category, suggested collection are auto-generated (AI via Requesty, with rule-based fallback).

## Feature list
Speed Dial 2 parity:
- Groups (tabs) with dials grid; drag-and-drop reorder; columns setting; compact layout
- Add bookmark (URL + title), paste many URLs at once, bulk select / move / delete
- Sort alphabetical / manual / most visited; click stats
- Keyboard navigation (Tab, arrows, Enter, Ctrl/Cmd+Enter), "/" to search
- Natural-language search ("saved this week", "most visited", "older than a year") + filters group:, site:, year:; typo tolerant
- Themes: light / dark / auto with separate backgrounds per mode, custom background image + opacity, custom fonts
- Selective groups per device
- Reload thumbnails for selected bookmarks
- Password-protected groups
- Shareable group links (read-only public link)
- Focus Mode (category + custom blocklists, schedules) via extension
- Import/export (Cove JSON) and Speed Dial 2 .json import

Cove additions (a–g from brief):
- a. Spotlight global launcher (above)
- b. Library tab: consolidated library with smart filters, pills, tags, and view types (grid, list, compact, gallery/board)
- c. AI assistant chat (Claude direct or Requesty, BYOK) that can answer questions over the user's library
- d. Restore points: full snapshot of the user's configuration + data; restore with preview
- e. Rediscover: older saves not opened in a while + recurring topics in the library
- f. Library Health: dead links, redirects, pages that refuse to be read (paywall/bot-block/no content), honest status per link
- g. Collections: group similar links (auto-suggested + manual), distinct from groups

SpeedDial .json import: validate links, generate tags/pills/categories, fetch thumbnails/screenshots. User has not yet supplied a sample export; build against the known Speed Dial 2 export format and verify once a sample is provided.

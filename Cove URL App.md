Here is the PR is the PRD for **Cove** — your intelligent URL library with rapid search, dual PIP modes, and an AI bookmark assistant.

---

# Product Requirements Document
## **Cove** — An Intelligent URL Library

| Document | Details |
|---|---|
| **Product name** | Cove |
| **Version** | 1.0 (PRD) |
| **Platform** | Progressive Web App (PWA) — desktop-first, responsive 280px → 2560px |
| **Author** | Google Design Team |
| **Status** | Draft for build |

---

## 1. Overview

**Cove** is an intelligent URL library for people who save valuable links but cannot retrieve them later. The interface delivers rapid capture, accurate search, and calm visualization of recent browsing and bookmark activity. It is designed for daily repeated use where saving must be instant and retrieval must feel more precise than browser history.

The app lets a user save a URL, rank it by recency and visit frequency, filter it by multiple time windows (last 10, 2 weeks, 30 days, 3 months, most visited), search it with ranked relevance, view results in a floating PIP window (standard + compact, always-on-top), and chat with Claude (Haiku / Sonnet) to get answers grounded strictly in their own bookmarks with source citations.

> **Product promise:** *"Save now. Find exactly when you need it."*

---

## 2. Problem Statement

People accumulate URLs across browsers, notes apps, chat threads, and email. When they need one of those URLs later, retrieval fails for four reasons:

1. **Fragmented storage** — links live in three or four unrelated places.
2. **Poor recall cues** — the user remembers a *topic*, not a title or domain.
3. **Weak time filtering** — browser history cannot cleanly answer "what did I open in the last two weeks about accessibility?"
4. **No contextual retrieval** — no existing tool answers "which of my saved design articles discuss motion accessibility?" using the bookmarks themselves.

Cove solves these with one local-first library, a semantic and keyword search surface with explicit time filters, and an AI assistant whose answers are grounded in the user's own saved links.

---

## 3. Goals

| # | Goal | Success signal |
|---|---|---|
| G1 | **Fast URL capture** | A URL is savable from the app or compact PIP in ≤ 3 seconds |
| G2 | **Precise retrieval** | Users can find a known link by partial title, domain, tag, collection, or time window |
| G3 | **Reveal browsing context** | Time filters and visit counts make the library self-organizing |
| G4 | **Bookmark-grounded assistance** | Claude answers questions using saved links, clearly identifying cited sources |
| G5 | **Desktop utility** | PIP modes provide search and open without leaving the current task |

**Non-goals (v1):**
- Web crawling / full-page indexing of bookmarked sites
- Browser history import or extension-based capture
- Multi-user or team collections
- Full document editing or annotation
- Public link sharing or social features
- Custom embedding providers or self-hosted models
- Accounts, cloud sync, or third-party analytics

---

## 4. Target Users

| Persona | Context | Primary need |
|---|---|---|
| **Researcher / Writer** | Collects sources across weeks | Retrieve by topic + time window |
| **Designer / Engineer** | Accumulates references, docs, tools | Fast capture + keyword/domain search |
| **Curious learner** | Reading backlog across disciplines | "Most visited" and "Unread" views |
| **Founder / PM** | Sends themselves links all day | Compact always-on-top search and open |

**Usage pattern:** 2–3 captures per day, 10–30 searches per week. Design must survive high repetition.

---

## 5. Design Principles

1. **The search field is the key to the Cove.** Search is the strongest visual object in every desktop state.
2. **A saved link is a calm record, not a card.** Dense, flat, hairline-separated rows. No heavy shadows.
3. **Time is a primary retrieval dimension.** Every filter exposes the active window.
4. **Compact modes preserve the same vocabulary.** Same icons, same result order, same actions — fewer pixels.
5. **AI connects saved knowledge without replacing human control.** Every claim carries a source chip; AI never implies it searched the public web.
6. **Motion explains where information went.** Tidal Recall motion is reserved for capture, search settlement, and mode change.
7. **Accessibility is part of the product.** Keyboard operation, contrast, zoom, ARIA live regions are release requirements.

---

## 6. Design System (Cove Interface Language)

### 6.1 Color tokens

| Token | Hex | Role |
|---|---|---|
| `--canvas` | `#F7F8F5` | App background |
| `--surface` | `#FFFFFF` | Panels, rows, popovers |
| `--surface-quiet` | `#EEF1EC` | Grouping, chips, preview stage |
| `--surface-dark` | `#182322` | Left rail |
| `--ink` | `#17201F` | Primary text |
| `--ink-secondary` | `#53605D` | Descriptions, metadata |
| `--ink-tertiary` | `#84908C` | Inactive controls |
| `--border` | `#D9DEDA` | Hairlines |
| `--border-strong` | `#AEB8B3` | Active outlines |
| `--sea` | `#176B63` | Primary action / active state |
| `--sea-hover` | `#12554F` | Primary hover |
| `--sea-soft` | `#DCEDE9` | Search matches, active pills |
| `--coral` | `#C95F45` | Quick capture, unread |
| `--coral-soft` | `#F6E5DF` | Unread badge background |
| `--amber` | `#B7791F` | Stale link / duplicate warning |
| `--amber-soft` | `#F7ECD4` | Stale badge background |
| `--success` | `#2F7D4A` | Connected / saved |
| `--danger` | `#B93832` | Invalid URL / failed request |
| `--focus` | `#176B63` | 3px focus ring, 2px offset |

**Voltage rule:** sea green fires only on primary action, active navigation, search focus, selected filters, and live search marks. Never as a large background or decorative gradient. Coral is semantic, never a brand flood.

### 6.2 Typography

Primary: **Google Sans Variable**. Memory display: **Newsreader** (light 300–400). Metadata: **JetBrains Mono**.

| Role | Family | Size | Weight | LH | Tracking |
|---|---|---|---|---|---|
| Wordmark | Google Sans | 18px | 650 | 22px | -0.02em |
| Query display (Cove Lens) | Newsreader | 72px (clamp) | 300 | 76px | -0.045em |
| Page title | Google Sans | 32px | 550 | 38px | -0.035em |
| Section title | Google Sans | 18px | 600 | 24px | -0.015em |
| Body | Google Sans | 15px | 400 | 23px | 0 |
| UI label | Google Sans | 13px | 550 | 18px | 0 |
| Eyebrow | Google Sans | 11px | 650 | 14px | 0.09em |
| Metadata | JetBrains Mono | 11px | 450 | 16px | 0.015em |
| Metric | Google Sans | 28px | 600 | 32px | -0.03em |

### 6.3 Spacing & geometry

`4 / 8 / 12 / 16 / 20 / 24 / 32 / 40 / 48 / 64 / 96px`

| Element | Radius | Shadow |
|---|---|---|
| Search lens | 14px | none |
| Popover | 14px | `0 12px 36px rgba(23,32,31,.12)` |
| Bookmark row | 10px | none |
| Chips / buttons | 9999px | none |
| Standard PIP | 12px | `0 16px 48px rgba(23,32,31,.18)` |
| Compact PIP | 22px | same as above |
| Avatar | 50% | none |

### 6.4 Shell

Desktop grid ≥1180px: `224px minmax(560px,1fr) 320px` × `88px minmax(0,1fr)`.
Command shelf 88px · search lens 52px · left rail 224px · context rail 320px · gutter 32px.

**Signature grid break:** the search lens overlaps the dark rail by 24px at ≥1180px.

---

## 7. Functional Requirements

### 7.1 Save a new URL

| ID | Requirement |
|---|---|
| FR-1.1 | User can save a URL from `Quick capture`, compact PIP, standard PIP, or the global `+` |
| FR-1.2 | Accepted paste forms: full URL with scheme; URL with selected text; plain domain (normalized to `https://`) |
| FR-1.3 | URL validation occurs on save action; an invalid URL shows `Enter a complete URL, such as https://example.com` |
| FR-1.4 | On successful validation the system fetches title, domain, favicon, and metadata from the URL. An optional internal preview image is generated only if provided by the page |
| FR-1.5 | User can edit title and assign a collection before saving |
| FR-1.6 | The bookmark is available immediately in the local database |
| FR-1.7 | Saving an existing URL creates a duplicate warning and offers `Open existing` |
| FR-1.8 | Supported link types: public HTTP(S) URLs, internal URLs where accessible, `.pdf` links, product pages, articles, and design references |
| FR-1.9 | Remote metadata failure preserves the entered URL and shows `Local index ready · remote title unavailable` |

### 7.2 Browse saved links

| ID | Requirement |
|---|---|
| FR-2.1 | The app provides default views: `Home`, `All links`, `Unread`, `Collections`, `Archive`, `Tags` |
| FR-2.2 | Home presents a compact activity summary and quick filters |
| FR-2.3 | All links displays a flat list or compact grid with favicon, title, domain, captured date, visit count, collection, and tags |
| FR-2.4 | User can switch between list and compact grid without losing search or filter state |
| FR-2.5 | Selecting a row opens the detail context in the right rail |
| FR-2.6 | Bulk selection is supported with actions: Move, Tag, Archive, Delete |

### 7.3 Search & filter

| ID | Requirement |
|---|---|
| FR-3.1 | Global search accepts free text and matches URL, title, description, collection, tags, and domain |
| FR-3.2 | Results are ranked by text relevance, recency, and visit frequency |
| FR-3.3 | Time filters: `Any time`, `Past 2 weeks`, `Past 30 days`, `Past 3 months`, `This year`, `Custom range` |
| FR-3.4 | Activity filters: `Recently added`, `Most visited`, `Last opened`, `Unread` |
| FR-3.5 | Additional filters: collection, tags, content type (Article, Video, Design, Tool, Documentation, PDF), domain, and archived state |
| FR-3.6 | Active filters appear as removable pills |
| FR-3.7 | `Last 10` is presented as a pinned Home activity list (`Last 10 links`) and as an optional quick filter |
| FR-3.8 | Empty search state explains available filters and provides `Clear filters` |
| FR-3.9 | Search results remain usable on slow networks by using the local index first |
| FR-3.10 | Search accepts a URL and recognizes it as a direct open action |

**URL search ranking weights:** exact title/URL match 1.0 · title partial 0.8 · tag 0.7 · collection 0.6 · domain 0.5 · description 0.4 · recency exponential decay · visit-frequency boost.

### 7.4 Open, organize, and maintain links

| ID | Requirement |
|---|---|
| FR-4.1 | A link can open in a new browser tab, the current window, or a PIP web view where supported |
| FR-4.2 | User can rename, recollect, tag, archive, and delete a bookmark |
| FR-4.3 | Archive removes a link from active lists but keeps it searchable when `Archived` is enabled |
| FR-4.4 | Visit count is updated when a URL is opened from Cove |
| FR-4.5 | `Last opened` is persisted for sorting and time filters |
| FR-4.6 | Duplicate detection is domain + normalized URL |
| FR-4.7 | User can pin important links to the top of a collection |
| FR-4.8 | Tag names are lowercase-normalized and de-duplicated on save |

### 7.5 Conversational retrieval

| ID | Requirement |
|---|---|
| FR-5.1 | `Ask Cove` opens a conversational panel with chat input, model selector (`Claude Haiku`, `Claude Sonnet`), source list, and clear-conversation action |
| FR-5.2 | User supplies their Anthropic API key in Settings → Integrations → Claude API |
| FR-5.3 | The API key is stored in encrypted local storage. The UI never displays the key after save; it displays only the final four characters |
| FR-5.4 | `Claude Haiku` is the default model for speed and cost; `Claude Sonnet` is available for deeper synthesis |
| FR-5.5 | Ask Cove can answer questions about saved links using bookmark metadata and extracted text when available |
| FR-5.6 | Answers include source chips with bookmark title, domain, and relevance rank |
| FR-5.7 | User can click a source chip to open the bookmark and its detail context |
| FR-5.8 | If no relevant bookmarks are found, Cove states `No saved links strongly support this answer.` and offers to search the library by keyword |
| FR-5.9 | Ask Cove never claims to have searched the public web |
| FR-5.10 | The assistant has a defined context limit and displays `Using 12 of 24 bookmarks` when retrieval is constrained |

### 7.6 PIP mode

| ID | Requirement |
|---|---|
| FR-6.1 | User can launch `Standard PIP` from the main app, system tray, or keyboard shortcut |
| FR-6.2 | Standard PIP is 320px × 112px with search field, one result row, Open, Always on top, Compact, Close |
| FR-6.3 | Compact PIP is 280px × 44px with tide mark, one-line search, one action button, and window controls on hover |
| FR-6.4 | Compact search opens a result popover immediately on type or explicit command |
| FR-6.5 | `Always on top` is off by default; activating it reflects the supported operating-system capability |
| FR-6.6 | PIP state survives route changes and main-window navigation |
| FR-6.7 | PIP search and main app search share the same ranking and filters |
| FR-6.8 | Opening a result from compact PIP preserves compact mode unless the user selects `Open and expand` |

**Window state:** `regular`, `pip`, `pip-compact`; flag `alwaysOnTop`; compact result popover max 360×280.

### 7.7 PWA behavior

| ID | Requirement |
|---|---|
| FR-7.1 | Cove is installable and provides standalone display, custom app icon, launch splash, and a responsive shell |
| FR-7.2 | All core bookmark data remains usable while offline |
| FR-7.3 | Saving a URL while offline stores the URL locally and syncs metadata when online |
| FR-7.4 | Claude conversations require a network connection and state that clearly |
| FR-7.5 | Notifications are limited to local reminders for unread links or review queues |
| FR-7.6 | No third-party tracking is included |
| FR-7.7 | The manifest icon set is purpose-drawn (no stock photography) |

---

## 8. UX Structure

### 8.1 Information architecture

```
Cove
├── Home
│   ├── Quick search
│   ├── Last 10 links
│   ├── Most visited
│   ├── To review
│   └── Recent collections
├── All links
├── Unread
├── Collections
│   └── Collection detail
├── Tags
├── Archive
└── Settings
    ├── General
    ├── Search
    ├── Claude API
    ├── PIP
    ├── Data
    └── About
```

### 8.2 Primary screen — Home / All links

1. **Left navigation rail** — dark, persistent, `224px`; active item uses sea-soft pill.
2. **Command shelf** — 88px; page title left, search lens center (overlapping rail 24px), controls right (`List`, `Quick capture`, overflow).
3. **Summary shelf** — 72px; four cells separated by 1px vertical rules: total links, added this week, to review, storage location. Not a card.
4. **Filter tide line** — scrollable pills.
5. **Result tide line** — result count, sort control, view toggle.
6. **Bookmark rows** — flat, hairline-separated, 88px min height.
7. **Right context rail** — `320px`, flush to viewport edge; detail or `Context` panel.

### 8.3 Bookmark row anatomy

`[favicon] [title] [snippet] [domain · captured · visits] [Open] [Ask Cove] [overflow]`

- Favicon stage 24px with 10px monogram fallback (`example.com` → `E`)
- Title max 2 lines · snippet 1 line · metadata in JetBrains Mono 11px
- Hover: bg `#F7F8F5` → `#EEF1EC`, title `#53605D` → `#17201F`, 3px sea left edge, actions fade 140ms
- No translation, scale, or reflow on hover

### 8.4 Quick capture

520px popover anchored beneath the capture button. Heading `Save to Cove`, field placeholder `Paste a URL`, auto-suggested title, `Save link` / `Save and open`. Save disabled until valid. Invalid message: `Enter a complete URL, such as https://example.com`.

### 8.5 Cove Lens (full-screen search)

Query at 72px Newsreader, `7vw` from the left, `48px` from the top. Matched terms as inline suggestions. Results in the lower 62%. Escape restores the previous route. Recall collapse sequence as described in §9.3.

### 8.6 Conversational panel

360px right drawer (a mode in the context rail on desktop, full screen on mobile). Header `Ask Cove`, model selector, connection status. Source chips 28px, `#EEF1EC`, 6px sea dot, numbered. Empty state offers three prompts:
- "What have I saved about accessible motion?"
- "Summarize my design systems reading."
- "Find the article about retrieval patterns."

### 8.7 PIP layouts

| Mode | Size | Composition |
|---|---|---|
| Standard | 320×112 | 44px search field; 68px result strip with favicon, title, domain, Open; controls fade in on hover; top 8px drag region marked by a 2px line |
| Compact | 280×44 | 28px tide mark · flexible input · 32px action · 36px window control cluster; result popover max 360×280 |

---

## 9. Interaction & Motion — "Tidal Recall"

| ID | Trigger | Behavior | Duration / Easing |
|---|---|---|---|
| M1 | Search focus | Lens expands 52→56px; 2px sea line rises 0→76% | 180ms `cubic-bezier(.2,.8,.2,1)` |
| M2 | Query settles | Shoreline sweep 2px line draws 18%→82%; result mark collapses vertically into one dot | 420ms `cubic-bezier(.22,1,.36,1)` |
| M3 | Selected result | Dot holds 200ms; row rises 8px and gains 3px sea edge | 320ms `cubic-bezier(.22,1,.36,1)` |
| M4 | Save confirmed | 6px coral droplet travels 24px down into the collection count; count increments after server confirmation | 260ms `cubic-bezier(.22,1,.36,1)` |
| M5 | PIP mode change | Shell compresses to top strip; search field is the only retained dimension | 360ms `cubic-bezier(.4,0,.2,1)` |
| M6 | Mark visited / read | Control compresses to 72% and rebounds; temporary line returns to the result dot | 180ms `cubic-bezier(.34,1.56,.64,1)` |
| M7 | Context rail | Fades 0→1, translates 12px→0 | 180ms `cubic-bezier(.2,.8,.2,1)` |

**Reduced motion:** replace travel and rebound with 80ms opacity/color changes; no autostart animation; results appear in final position; every confirmation and state change is retained.

---

## 10. Accessibility & Performance

- Keyboard focus order: nav → search → filters → results → context actions
- Focus ring: 3px `#176B63`, 2px offset
- Minimum target 44×44px · body text 15px · search text 17px · PIP 13px (15px in accessible mode)
- Search results announced via `aria-live="polite"`
- WCAG AA contrast for all essential text and controls
- Color never the sole indicator of unread / archived / stale / connection state — always paired with icon or label
- Functional at 200% zoom and 280px width; right rail becomes a full-width bottom sheet
- Performance budgets: first usable route ≤ 2.0s mid-range mobile / ≤ 1.2s desktop; search response p95 ≤ 250ms; capture confirmation ≤ 500ms; animations never block typing or keyboard selection
- Strings for slow networks: `Saving locally…`, `Updating link details…`, `Local index ready · remote title unavailable`

---

## 11. Data Model

```
Bookmark {
  id, url, normalizedUrl, title, description, domain,
  faviconUrl, previewImageUrl, contentType,
  collectionIds[], tags[],
  createdAt, updatedAt, lastOpenedAt,
  visitCount, isUnread, isArchived, isPinned
}

Collection { id, name, description, createdAt, updatedAt, pinnedBookmarkIds[] }

SearchQuery {
  text, filter: { start, end, collectionIds[], tags[], contentType[],
  domain, archived, unread }, sort, limit
}

ChatConversation { id, createdAt, model, messages[], citedBookmarkIds[] }
Settings { view, density, searchBehavior, claudeApiKeyRef, claudeModel, pipState }
```

**Claude API settings fields:** provider `Anthropic`, `apiKey`, `claudeApiKeyRef`, `claudeModel` (`claude-haiku` | `claude-sonnet`), `connectionStatus` (`not_configured` | `connected` | `invalid_key` | `network_error`), `lastCheckedAt`.

---

## 12. Edge Cases & Error States

| Case | Behavior |
|---|---|
| URL saved offline | Store locally; show `Saved locally`; fetch metadata when online |
| Duplicate URL | Show amber `Saved before` badge; offer `Open existing` |
| Invalid URL | Preserve input; show `Enter a complete URL, such as https://example.com` |
| Remote metadata fails | Keep URL + domain; show `Local index ready · remote title unavailable` |
| Unavailable favicon | Show domain monogram (`example.com` → `E`) |
| No search results | `No links match "accessibility motion" in the past 30 days.` + `Clear filters` |
| Claude key missing | Disable chat send; show `Add your Claude API key to ask Cove about saved links.` |
| Claude key invalid | Status `Invalid API key`; retain local search |
| Claude network failure | `Cove could not reach Claude. Your bookmarks are still available locally.` |
| Opening unsupported URL | Keep row active; show `This link cannot be previewed here. Open in browser?` |
| Corrupt local index | Preserve export; offer `Rebuild local index` |
| AI question outside bookmarks | State `No saved links strongly support this answer.`; never fabricate a source |

---

## 13. Acceptance Criteria

1. Save a URL from the main app or compact PIP and find it via partial title, domain, or tag within 250ms.
2. Filter by `Past 2 weeks`, `Past 30 days`, `Past 3 months`, `Most visited`, and `Last 10` without losing the query.
3. Switch between List and Compact grid while preserving query and filter state.
4. Open a bookmark from a standard or compact PIP result.
5. Pin compact PIP always-on-top when supported by the platform.
6. Configure a Claude API key and select `Claude Haiku` or `Claude Sonnet`.
7. Ask a question about saved links and receive an answer with clickable source bookmarks.
8. Use the app offline to browse and search the local bookmark database.
9. Install Cove as a PWA and launch it in standalone display.
10. Navigate search, results, filters, bookmark actions, and PIP controls entirely by keyboard.
11. Preserve search, filters, selected bookmark, density, and PIP state across reloads.
12. Detect and label duplicate URLs before saving.

---

## 14. Release Plan

| Milestone | Scope |
|---|---|
| **M1 — Foundation** | PWA shell, local data layer, save URL, list view, keyword search |
| **M2 — Retrieval** | Time filters, activity filters, collections, tags, ranking, detail context |
| **M3 — PIP** | Standard PIP, compact PIP, always-on-top, search popover, deep links |
| **M4 — Ask Cove** | Claude API settings, Haiku + Sonnet, retrieval context, source chips, empty/error states |
| **M5 — Polish** | Tidal Recall motion, accessibility audit, offline behavior, install experience, performance optimization |

---

## 15. Success Metrics

| Metric | Target |
|---|---|
| Time to save a URL | ≤ 3 seconds |
| Search result latency (local) | p95 ≤ 250ms |
| Search success rate | ≥ 85% find target within three interactions |
| Seven-day return usage | ≥ 40% |
| PIP task success | ≥ 70% of launched searches open a relevant result |
| Ask Cove source accuracy | ≥ 90% of cited answers map to relevant saved links |
| PWA install rate | ≥ 20% of desktop active users |
| Offline browse completion | ≥ 95% of local routes usable offline |

---

## 16. Voice & Tone.

Clear, observant, concise, quietly intelligent. System strings are specific and reassuring.

- `Saved to Cove.`
- `12 links found in the past 30 days.`
- `No links match "accessible motion".`
- `Add your Claude API key to ask Cove about saved links.`
- `This source is not available offline.`
- `Always on top`
- `Open link`
- `Search titles, URLs, tags, or ask Cove…`

---

## 17. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Keyword search feels weak for long libraries | Combine token matching with recency and visit rank; surface "most visited" and "last 10" as first-class views |
| Claude answers hallucinate sources | Restrict generation to retrieved bookmark content; every citation clickable; refuse when support is weak |
| PIP becomes inconsistent across platforms | Define the visual spec for 320×112 / 280×44; degrade to in-app overlay where a native window is unavailable |
| Dense rows feel noisy | Offer List and Compact density; preserve generous type spacing and stable row heights |
| URL metadata fetch is slow or unreliable | Save first from local data; show `Saved locally`; update details in background |

---

Shall I proceed to wire this up against your JSON schema next — mapping your bookmark objects onto the `Bookmark` / `Collection` / `SearchQuery` model above and building the seed library for the demo?
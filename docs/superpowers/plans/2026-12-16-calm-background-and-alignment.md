# Calm Background Scenes and New-Tab Alignment Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Calm animated-background style (four slow Zen scenes) to the Cove new tab, and fix the two highlighted alignment problems (Open Cove menu footer, group tabs).

**Architecture:** Everything lives in `extension/`. Scenes are CSS/SVG layers (no JS animation loop) mounted into the existing `#bg` element by a small module `extension/lib/calm.js`, styled in a new `extension/calm.css`. The two alignment fixes are CSS plus a small restructure of the group-tab strip (a persistent scrolling row with the Manage link pinned beside it). Verification is Playwright, extending `e2e/extension.spec.ts`.

**Tech Stack:** Vanilla ES modules and CSS (MV3 extension, Chrome 116+), Playwright (`@playwright/test`) with the unpacked extension.

**Spec:** `docs/superpowers/specs/2026-12-16-calm-background-and-alignment-design.md`

## Global Constraints

- Scope: `extension/` and `e2e/extension.spec.ts` only. No change to the web app, popup, options page, or API.
- MV3, `minimum_chrome_version` 116: no remote code, no downloads. Unprefixed `mask-image` needs Chrome 120 and `scrollbar-width` needs 121, so also write `-webkit-mask-image` and `::-webkit-scrollbar { display: none }`.
- Scenes animate only `transform` and `opacity` (no animated `filter`, no animated `box-shadow`); one cycle is 40-120 s; nothing flashes.
- Reduced motion is already handled page-wide by `styles.css` (`animation: none !important`). Do not add a JS check.
- Stored shape: `ntPrefs.background = { kind: "calm", scene }`. Leave `DEFAULT_PREFS` in `lib/prefs.js` untouched (`scene` stays absent until chosen). Prefs saved by older versions must keep working.
- Calm scenes use the existing light-ink path (`on-photo` class) and the existing Dim slider (default Dim is 0.3, from `DEFAULT_PREFS`). The default background (`kind: "cove"`) stays still.
- The style is named **Calm**, not "Zen" (Zen is the Z-key mode).
- Working copies of `extension/*` and `e2e/extension.spec.ts` are CRLF (the index is LF): anchor edits on single lines, never across a line break.
- Do not commit or push unless the user asks; the current branch is `main`, so branch first if committing. Steps named "Checkpoint" are the places to offer a commit. Nothing is deployed (the extension is loaded unpacked).
- The repo is public: screenshots stay local, never committed.

## Review Focus

Failure modes the spec implies that most likely bite a person; each has a test in the task named in brackets.

1. Dragging the Dim slider fires many events; the scene must not restart or jump. [Task 3]
2. System "reduce motion" on: the scene must stand still, with the page still readable. [Task 3]
3. Prefs from another version: `kind: "calm"` with a missing or unknown `scene` must show Mist, no page error. [Task 3]
4. Leaving Calm must remove every layer and animation (no leftover running work), and returning must restore them. [Task 3]
5. Group tabs: clicking a visible tab must not jump the strip; a group that is off-screen on load must be scrolled into view; with few groups there are no fade edges and the pill hugs its content. [Task 2]
6. The five-button Style row must not overflow the 360px Customize panel. [Task 3]

---

## Setup (once, before Task 1)

- [ ] Start the API in dev mode in a separate terminal and leave it running (PowerShell): `$env:COVE_DATA="memory"; $env:AUTH_MODE="dev"; pnpm --filter @workspace/api-server run dev`. This is the localhost case the project notes call "required": the extension spec creates data.
- [ ] Baseline: `pnpm exec playwright test e2e/extension.spec.ts --project=chromium`. Expected: all pass. If Chromium is missing: `pnpm exec playwright install chromium`.

---

### Task 1: Open Cove menu footer stays on one line

**Files:**
- Modify: `extension/newtab.css` (the `.menu .menu-foot` rules), `extension/newtab.js` (the `menu-foot` span in `buildMenus()`)
- Test: `e2e/extension.spec.ts` (add after the test "new tab: Open Cove menu links to the web app")

**Interfaces:**
- Produces: `.menu-foot > span` truncates with an ellipsis and carries `title` = the full host; `.menu-foot > a` never wraps or shrinks.

- [ ] **Step 1: Write the failing test** named `new tab: Open Cove menu footer keeps a long address on one line`. In the `connected` describe: set viewport 1872x902, click `#apps-btn`, assert `#apps-menu .menu-foot > span` has a `title` attribute equal to its own text, then overwrite its `textContent` with `cove-50048971132.development.catalystappsail.in` and measure in-page:
~~~ts
const m = await nt.evaluate(() => {
  const menu = document.querySelector("#apps-menu")!.getBoundingClientRect();
  const span = document.querySelector("#apps-menu .menu-foot > span")!;
  const link = document.querySelector("#apps-menu .menu-foot > a")!.getBoundingClientRect();
  return { hostH: span.getBoundingClientRect().height, linkH: link.height, lineH: parseFloat(getComputedStyle(span).lineHeight), linkRight: link.right, menuRight: menu.right };
});
expect(m.hostH).toBeLessThanOrEqual(m.lineH * 1.5);
expect(m.linkH).toBeLessThanOrEqual(m.lineH * 1.5);
expect(m.linkRight).toBeLessThanOrEqual(m.menuRight - 8);
~~~
End by pressing Escape and restoring the viewport to 1440x900.
- [ ] **Step 2: Run it to see it fail.** `pnpm exec playwright test e2e/extension.spec.ts --project=chromium -g "menu footer"`. Expected: FAIL (missing `title` first, and `hostH` over the limit once that is fixed).
- [ ] **Step 3: Implement.** In `newtab.css` add (exact):
~~~css
.menu .menu-foot { gap: 12px; }
.menu .menu-foot span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.menu .menu-foot a { flex: none; white-space: nowrap; }
~~~
In `buildMenus()` give the host span `title: host`.
- [ ] **Step 4: Run it to see it pass**, then the whole spec once. Expected: PASS.
- [ ] **Step 5: Checkpoint** (offer a commit): `extension/newtab.css extension/newtab.js e2e/extension.spec.ts`, message "extension: Open Cove menu footer keeps its address on one line".

---

### Task 2: Group tabs on one scrolling row

**Files:**
- Modify: `extension/newtab.html` (the `#tabs` nav), `extension/newtab.css` (the `.tabs` block), `extension/newtab.js` (`renderTabs()`, `buildMenus()`, new helpers)
- Test: `e2e/extension.spec.ts`

**Interfaces:**
- Produces (DOM): `#tabs` stays the pill (`nav.tabs`; still hidden when there are no groups, in zen, or not connected). Inside it, in this order: `#tabs-scroll` (`div.tabs-scroll`, `role="tablist"`, `aria-label="Groups"`; **static in the HTML and never detached**, so `scrollLeft` survives re-renders; its children are the `button.tab[role=tab]` per group) and `#tabs-manage` (`a.tab.manage`, static in the HTML: `<span data-icon="plus"></span><span>Manage</span>`, `title="Add or arrange groups in Cove"`; its `href` is set in `buildMenus()` with `toCove("/home")` like `#brand`). `#tabs-scroll` carries class `fade-l` while content is hidden past its left edge and `fade-r` past its right edge.
- Produces (JS): `renderTabs(): void` keeps its name and signature; new `syncTabFades(): void` and `revealActiveTab(): void`, both called at the end of `renderTabs()`; `syncTabFades()` also runs on the strip's `scroll` (passive) and on window `resize`.

- [ ] **Step 1: Write the failing tests.** Add a helper beside `api()`:
~~~ts
async function withExtraGroups<T>(n: number, fn: () => Promise<T>): Promise<T> {
  const ids: number[] = [];
  try {
    for (let i = 1; i <= n; i++) {
      const g = await api<{ id: number }>("/groups", { method: "POST", body: JSON.stringify({ name: `Tabs ${RUN} ${String(i).padStart(2, "0")} group` }) });
      ids.push(g.id);
    }
    return await fn();
  } finally {
    for (const id of ids) await api(`/groups/${id}`, { method: "DELETE" }).catch(() => {});
  }
}
~~~
(The name must not contain `E2E <RUN>`: the existing test finds the seeded tab by that substring.) Then a test `new tab: 14 groups share one row, line up with the grid, and scroll`, inside `withExtraGroups(13, …)`, at 1872x902 after a reload, waiting until `#tabs-scroll [role=tab]` count is at least 14. Assert, in order:
  1. every tab's `getBoundingClientRect().top` is within 1px of the first tab's;
  2. `#tabs` left and right equal `#grid` left and right (±1px);
  3. `#tabs-manage` is visible, its left is at least `#tabs-scroll`'s right minus 1, and its right is at most `#tabs`'s right;
  4. `#tabs-scroll` has `fade-r` and not `fade-l`; after setting `scrollLeft = scrollWidth`, it has `fade-l` and not `fade-r` (use `expect.poll`);
  5. the document does not scroll sideways (`scrollWidth ≤ innerWidth`);
  6. vertical wheel over the strip (`nt.mouse.move` to its centre, then `nt.mouse.wheel(0, 200)`) increases `scrollLeft` and leaves `window.scrollY` at 0;
  7. clicking the tab nearest the strip's centre (it is fully visible) changes `scrollLeft` by at most 2px (no jump);
  8. clicking the last tab makes it `aria-selected="true"` and puts its whole rect inside `#tabs-scroll`'s rect.
  Afterwards (still in the test, after the extra groups are deleted) restore `activeGroupId` with `store(nt, { activeGroupId: groupId })`, reload, wait for the original tab count (`expect.poll`), and assert `#tabs-scroll` has neither fade class and `#tabs` is narrower than `#grid`. Restore the 1440x900 viewport.
- [ ] **Step 2: Run to see it fail.** `-g "14 groups"`. Expected: FAIL (tabs wrap onto several rows; `#tabs-scroll` does not exist).
- [ ] **Step 3: HTML.** Replace the `<nav class="tabs" id="tabs" role="tablist" aria-label="Groups"></nav>` line with the nav described under Interfaces (no `role` on the nav).
- [ ] **Step 4: CSS in `newtab.css`.** (a) `.tabs`: remove `flex-wrap` and `justify-content`; add `align-items: center`; keep `width: fit-content; max-width: 100%` and the pill look, so a short strip hugs its content and a long one fills the grid width. (b) `.tabs-scroll`: `display: flex; gap: 2px; min-width: 0; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none` plus the `::-webkit-scrollbar` rule, and a fade mask driven by `--fl` and `--fr` (both default `0px`; `.fade-l { --fl: 28px }`, `.fade-r { --fr: 28px }`; mask is `linear-gradient(90deg, transparent, #000 var(--fl), #000 calc(100% - var(--fr)), transparent)` in both prefixed and unprefixed forms). (c) `.tab { flex: none; white-space: nowrap }`. (d) `.tabs-scroll .tab:focus-visible { outline-offset: -2px }`, because the scroll container would clip the default outer outline.
- [ ] **Step 5: JS in `newtab.js`.** `renderTabs()` now fills `#tabs-scroll` with `replaceChildren(...)` (never replaces the element itself), keeps `nav.hidden = !groups.length`, drops the old creation of the Manage link, then calls `syncTabFades()` and `revealActiveTab()`. `revealActiveTab()` does nothing if the active tab is fully inside the strip with 32px clear of each edge; otherwise it centres it with `scrollTo({ left, behavior: "auto" })` (my call: instant, to stay calm; never `scrollIntoView`, which can scroll the page). Add a non-passive `wheel` listener on the strip: a mostly-vertical wheel scrolls it sideways with `preventDefault()` only while it can still move in that direction; at either end the page scrolls normally.
- [ ] **Step 6: Run the new test, then the whole spec.** Expected: PASS.
- [ ] **Step 7: Checkpoint** (offer a commit): `extension/newtab.html extension/newtab.css extension/newtab.js e2e/extension.spec.ts`, message "extension: group tabs on one scrolling row, aligned with the tile grid".

---

### Task 3: Calm engine, the Mist scene, and the Customize wiring

**Files:**
- Create: `extension/lib/calm.js`, `extension/calm.css`
- Modify: `extension/newtab.html` (link `calm.css` after `newtab.css`; Background section), `extension/newtab.js` (import; `applyBackground()`; scene swatches; `syncDrawer()`)
- Test: `e2e/extension.spec.ts`

**Interfaces:**
- Produces (`lib/calm.js`):
~~~js
/** @typedef {{ id: string, name: string, base: string, art: string, layers: number }} CalmScene */
export const CALM_SCENES;            // CalmScene[]; this task: [mist] only. base = solid colour under the layers; art = a CSS background-image value for the drawer swatch
export function getScene(id)         // CalmScene; unknown or missing id -> CALM_SCENES[0]
export function mountScene(bg, id)   // void. Sets bg.dataset.scene and bg.replaceChildren(...layers), each an <i class="layer"> with --i set. IDEMPOTENT: when bg.dataset.scene already equals the resolved id it does nothing (layer elements keep identity)
export function clearScene(bg)       // void. Removes bg.dataset.scene and all children
~~~
- Produces (DOM): `#bg-kind` gains `<button data-v="calm">Calm</button>` second (after Cove); `#calm-scenes` (`span.seg.wp-grid` inside `div.setting.sub.wp-row[data-show-if-bg="calm"]`) holds one `button.wp[data-v=<id>]` per scene (`title` and `aria-label` "<Name> scene"); the Dim row's `data-show-if-bg` becomes `"solid sample image calm"`; the Style row becomes `class="setting stack"` with `#bg-kind` as `class="seg wrap"` (existing classes, used by "Tile style"), so five buttons wrap instead of overflowing.

- [ ] **Step 1: Write the failing tests** (all clean up with `nt.evaluate(() => chrome.storage.local.remove("ntPrefs"))` in `finally` and reload):
  - `new tab: Calm mounts a scene that keeps running while Dim changes`: open the drawer (`,`), click `#bg-kind button[data-v="calm"]`; poll prefs `background.kind` = `"calm"`. Assert `#bg[data-scene="mist"]` with `#bg > .layer` count 3; `html` has `custom-bg` and `on-photo`; `#calm-scenes button[data-v="mist"]` is `aria-pressed="true"`; `#bg-dim` is visible. In-page, the animations on the layers (`document.getAnimations()` filtered by `bg.contains(a.effect.target)`) number at least 3, are all `running`, each `effect.getTiming().duration` is between 40000 and 120000, and every keyframe property is `transform` or `opacity` (ignore `offset`, `easing`, `composite`, `computedOffset`). Then set `dataset.probe = "1"` on the first layer, record its animation's `currentTime`, `fill("0.5")` the `#bg-dim` range (poll prefs `dim` = 0.5), and assert the probe is still there and `currentTime` did not decrease.
  - `new tab: Calm stands still under reduced motion`: `nt.emulateMedia({ reducedMotion: "reduce" })`, choose Calm; layers exist but zero layer animations; reset `emulateMedia({ reducedMotion: null })` in `finally`.
  - `new tab: an unknown Calm scene shows Mist, and leaving Calm clears the layers`: `store(nt, { ntPrefs: { background: { kind: "calm", scene: "nope" } } })`, reload, assert `#bg[data-scene="mist"]`; click `#bg-kind button[data-v="solid"]`; assert `#bg` has no `data-scene` attribute, zero children, zero layer animations; click Calm again and assert the layers are back. (`afterEach` already fails on any page error.)
  - `new tab: five style buttons fit the Customize panel`: drawer open at 1440x900; `#drawer .drawer-body` has `scrollWidth <= clientWidth + 1` and `#bg-kind`'s right edge is within the body's right edge.
- [ ] **Step 2: Run to see them fail.** `-g "Calm"` and `-g "five style"`. Expected: FAIL (no Calm button).
- [ ] **Step 3: Create `lib/calm.js`** per Interfaces with the Mist scene: id `mist`, name "Mist", base `#0b2e36`, 3 layers (starting values, tune under Task 4's gate): large soft radial-gradient fields in teal `#2fa7a0`, blue `#1d5f8a` and peach `#ffb47a` at low alpha, each drifting a few percent of the viewport and scaling 1 to 1.12, `ease-in-out infinite alternate`, 70/85/95 s, negative delays so layers start out of phase. `art` is the same gradients flattened for the swatch.
- [ ] **Step 4: Create `calm.css`.** `.bg[data-scene] { overflow: hidden }`; `.bg[data-scene] > .layer { position: absolute; will-change: transform, opacity }`; per-scene rules keyed on `.bg[data-scene="mist"]` with the `@keyframes` for it (name them `calm-mist-*`). Link it in `newtab.html` after `newtab.css`. Keep the existing `.bg::after` dim overlay on top (it is later in paint order than the layers).
- [ ] **Step 5: Wire `newtab.js`.** Import `CALM_SCENES, getScene, mountScene, clearScene`. In `applyBackground()`: call `clearScene(bg)` whenever `b.kind !== "calm"`; add a `"calm"` branch (sets `custom = true`, `onPhoto = true`, `bg.style.backgroundColor = getScene(b.scene).base`, `--dim` from `b.dim ?? 0.15` like Samples, then `mountScene(bg, b.scene)`), and extend the `root.style.backgroundColor` line so Calm uses the scene's `base`. Add `renderCalmScenes()` (same pattern as `renderWallpapers()`; a click does `setPrefs({ background: { kind: "calm", scene: id } })`) and call it from `syncDrawer()` next to `renderWallpapers()`; there also `setSeg("calm-scenes", kind === "calm" ? getScene(prefs.background.scene).id : "")`. Edit the HTML as described under Interfaces.
- [ ] **Step 6: Run the new tests, then the whole spec.** Expected: PASS. Existing test "Customize drawer changes apply live and persist" must still pass.
- [ ] **Step 7: Checkpoint** (offer a commit): `extension/lib/calm.js extension/calm.css extension/newtab.html extension/newtab.js e2e/extension.spec.ts`, message "extension: Calm background style with the Mist scene".

---

### Task 4: Tide, Ripples and Fireflies, with the readability gate on every scene

**Files:**
- Modify: `extension/lib/calm.js` (three more scenes; deterministic firefly variables), `extension/calm.css`
- Test: `e2e/extension.spec.ts`

**Interfaces:**
- Consumes: `CALM_SCENES`, `mountScene()` and the DOM contract from Task 3.
- Produces: `CALM_SCENES` order `mist, tide, ripples, fireflies` with `layers` 3, 3, 3, 14.

- [ ] **Step 1: Write the failing test** `new tab: every Calm scene runs slowly and keeps text readable`, looping over the scene ids and `layers` read in-page with `await nt.evaluate(async () => (await import("./lib/calm.js")).CALM_SCENES.map(({ id, layers }) => ({ id, layers })))` (an extension page can import its own module). For each: click its `#calm-scenes button[data-v=<id>]`; assert `#bg[data-scene=<id>]`, layer count equals `layers`, every layer has a running animation with the same duration (40000-120000) and `transform`/`opacity`-only checks as Task 3. Then the readability gate, with a helper `maxBlockLuminance(page)`: hide `.top, .wrap, .quick` (`visibility: hidden`) so only the background is captured; for phase in `[0, 0.25, 0.5, 0.75]` pause every animation and set `currentTime = phase * getComputedTiming().duration`, wait one animation frame, `page.screenshot()`, decode the PNG in-page (`createImageBitmap` onto a canvas), split into 16x16 blocks, compute each block's mean relative luminance (sRGB to linear, `0.2126 R + 0.7152 G + 0.0722 B`), and return the maximum. Assert it is at most 0.12 at every phase (white text then has at least 6.2:1, headroom for the 78% muted greeting). Restore visibility and storage in `finally`.
- [ ] **Step 2: Run to see it fail.** `-g "every Calm scene"`. Expected: FAIL (the first missing swatch, `tide`).
- [ ] **Step 3: Implement the scenes** (starting values; the gate is the arbiter):
  - **Tide** (`#08262f`): 3 layers, each a double-width band whose `background-image` is an inline SVG wave (data URI, seamless over half its width), fills `#3aa6a0`, `#2b7fa0`, `#8fd0c8` at 0.10-0.22 alpha, sitting at about 55%, 68% and 80% of the height; `transform: translateX(0)` to `translateX(-50%)`, `linear infinite`, 110/90/75 s.
  - **Ripples** (`#0a2a33`): 3 layers, each a thin ring (1px border, `rgb(190 235 230 / .35)`, `border-radius: 50%`, elliptical about 2.2:1) at fixed spots near 22%/30%, 68%/55% and 40%/78%; `transform: scale(.15)` to `scale(1.4)` while opacity goes 0, 0.5, 0, `ease-out infinite`, 48/56/64 s, negative delays so a ring is already part-way out at load.
  - **Fireflies** (`#14152e` with a dusk gradient set from `calm.css` on `.bg[data-scene="fireflies"]`, which wins over the inline reset in `applyBackground()`): 14 layers, each a 6px soft radial-gradient dot in warm `#ffe0a0`; `mountScene()` sets inline `--x` (percent across, golden-ratio spread: `(i * 0.618) mod 1`), `--dur` (40-70 s), `--delay` (negative) and `--drift` from fixed formulas of the index, so output is identical every load (no `Math.random()`); each dot rises about 45vh with opacity 0, 0.7, 0.
  - Each scene's `art` is a static gradient approximating it, for the swatch.
- [ ] **Step 4: Run the new test, then the whole spec.** If the gate fails for a scene, dim its layer alphas or darken its `base` rather than raising the threshold. Expected: PASS.
- [ ] **Step 5: Checkpoint** (offer a commit): `extension/lib/calm.js extension/calm.css e2e/extension.spec.ts`, message "extension: Tide, Ripples and Fireflies scenes, with a readability check".

---

### Task 5: Full pass and visual review

**Files:** none in the repo (throwaway script and PNGs go outside it, e.g. the session scratchpad).

- [ ] **Step 1: Whole spec green.** `pnpm exec playwright test e2e/extension.spec.ts --project=chromium`. Expected: all pass. The web-app specs (`layout`, `pills`) do not touch `extension/` and are not part of this check. Confirm the editor shows no new diagnostics in `e2e/extension.spec.ts`.
- [ ] **Step 2: Screenshots, viewed by eye.** Using a throwaway script that launches the extension the same way `e2e/extension.spec.ts` does, at 1872x902: (1) menu open with the long address; (2) the page with 14 groups, with the second to last tab active; (3) each Calm scene at default Dim; (4) Zen mode (`Z`) on each scene; (5) Customize open on Calm; (6) a group tab focused with the keyboard (focus ring not clipped). Read each PNG. Judge "soothing, not flashy": no scene should look busy or glow-y; tune colours or alphas if one does.
- [ ] **Step 3: Motion sanity.** For one scene, screenshot twice 5 s apart: movement must be barely perceptible (a small, smooth shift), never a jump.
- [ ] **Step 4: Load check for the owner.** In Chrome: `chrome://extensions`, reload the unpacked `extension/` folder, open a new tab, press `,`, Background, Calm. Optionally watch Chrome's Task Manager (Shift+Esc) while a scene idles: CPU should stay near zero. Report the result and screenshots (local paths) to the user; do not commit them.

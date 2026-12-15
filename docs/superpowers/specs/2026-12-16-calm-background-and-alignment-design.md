# Calm background scenes and two new-tab alignment fixes

Date: 2026-12-16 · Scope: `extension/` only (new tab page) · Size: small change (short design)

## Intent

The Cove new tab is opened dozens of times a day. The owner wants it to feel calm: a soothing, slow, "Zen" animated background that never flashes or draws the eye. While looking at the page they also spotted two alignment problems (highlighted in a screenshot at 1872px wide, 14 groups, server on a long Catalyst host).

## Goals

1. A new **Calm** background style in Customize → Background, next to Cove / Samples / Color / Picture, with four scenes: **Mist**, **Tide**, **Ripples**, **Fireflies**. Picked from a row of small static swatches, like Samples.
2. The Open Cove menu footer never wraps: the server address shrinks with an ellipsis (full address in a tooltip) and "Open Cove ↗" stays on one line.
3. The group tabs sit on one row that scrolls sideways with soft fade edges; the pill lines up with the tile grid's left and right edges; the active group scrolls into view; Manage stays pinned at the right end.

## Non-goals

- No change to the default background (it stays still) or to Samples / Color / Picture.
- No changes to the web app, the popup, the options page, or the Cove API.
- No in-app speed or "pause" control. The OS "reduce motion" setting is the off switch (already applied page-wide by `styles.css`).
- The Open Cove menu's 3-column grid (last row has two items and an empty cell) is not touched unless asked.

## Anti-goals (a failure even if it works)

- Anything that flashes, pulses fast, or has high contrast against the text.
- Scenes that cost noticeable CPU/GPU or battery on a page that is opened constantly.
- Text on the page becoming harder to read on a scene.
- A new tab that shifts or jumps while the scene starts.

## Constraints

- MV3 extension: no remote code, no downloads. Scenes are CSS gradients and inline SVG, so they work offline and stay crisp at any size.
- Animate only `transform` and `opacity` on pre-softened gradient layers (no animated `filter: blur`), cycles of 40-120 s.
- Honour `prefers-reduced-motion` (already global in `styles.css`); background tabs are throttled by the browser.
- Preferences stay on the device (`ntPrefs.background = { kind: "calm", scene }`); a new `kind` must not break stored prefs from older versions.
- "Zen" already names the Z-key mode (clock and search only), so the new style is called **Calm**. The two combine.
- Scenes are mid-to-dark so the existing light-ink path (`on-photo`) keeps text readable; the existing Dim slider applies.
- Deploy/verify rules from project memory: Development only; verification of extension behaviour needs the local in-memory server (`COVE_DATA=memory AUTH_MODE=dev`), which is the "required" case for localhost.

## Approaches considered

**Scenes**
- *CSS/SVG layers (chosen).* Zero JS animation loop, compositor-only, offline, tiny. Limits the scenes to shapes you can build from gradients and SVG, which suits calm.
- *Canvas/WebGL.* Richer (noise fields, particles) but a JS frame loop on every new tab: more battery, more code, more to pause and test.
- *Video/Lottie assets.* Big files, blurry at 4K, bloats the extension package. Rejected.

**Group tabs**
- *One scrolling row with fades, Manage pinned (chosen).* One tidy row, always aligned with the grid; scales to any group count.
- *Wrap, left-aligned, in a rounded rectangle.* Fixes ragged centering but still takes two or three rows at 14 groups.
- *"More ▾" overflow menu.* Hides groups behind a click; the 1-9 hotkeys already cover quick jumps.

## Decisions (as agreed)

The owner approved the design as proposed on 2026-12-16 ("go ahead", and asked that the alignment fixes be included). The four scene names and looks were presented in text and not changed.

- **Mist:** peach and teal colour fields drifting slowly (the current Cove look, alive).
- **Tide:** layered, softened waves sliding sideways.
- **Ripples:** faint rings spreading from a few points on still water.
- **Fireflies:** a few dim lights rising slowly over a dusk gradient.

## Left to the builder (marked as my calls)

- Exact colours, cycle lengths, number of layers per scene, and swatch artwork. Keep every scene dim enough that `--hero-ink` text passes contrast at the default Dim.
- Whether Mist needs a light-ink/dark-ink variant for the light theme (default: light ink, like Samples).
- Fade-edge and scroll implementation for the tab row (CSS mask + `scrollIntoView`, wheel to horizontal scroll); keyboard 1-9 and arrow behaviour must keep working.
- Menu footer: address takes the remaining space and truncates; link is `white-space: nowrap` and does not shrink.

## Verification

Playwright with the extension loaded (existing `e2e/extension.spec.ts` setup), at 1872x902 with 14 groups and the long host:
- menu footer: address and link each on one line (rect heights), link fully inside the menu;
- tabs: all tabs share one row (equal top), pill left/right equal the grid's, active tab inside the visible strip;
- Calm: choosing a scene saves `kind: "calm"`, the scene layers have a running animation, and with `reducedMotion: "reduce"` they have none; text contrast measured on each scene;
- the rest of the extension spec still passes (the web app's layout and pill specs are not touched); screenshots of each scene and the two fixed areas, kept local (the repo is public).

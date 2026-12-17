import { useEffect, useRef, useState } from "react";
import { detectAuthStep, type AuthStep } from "./auth-step";
import { frameContentHeight, hasCoveSheet, hostTokenCss, readFrameNotice, settleHeight, syncFrameTokens, visibleMarkerIds, type FrameNotice, type HeightState } from "./auth-frame";

/** How long a Zoho toast stays on Cove's card after Zoho itself hides it. */
const NOTICE_HOLD_MS = 4500;
/** Ticks (250 ms each) a blank frame keeps the last known step before the card falls back to "unknown". */
const UNKNOWN_HOLD_TICKS = 8;
/** A frame document that stays hidden this long (never themed and drawn: a screen the sizer cannot read, a blocked sheet) is shown anyway, so the box can never stay blank. */
const REVEAL_FAILSAFE_MS = 4000;
/** A changed height gets one quick second look at this delay (see settleHeight), so a step settles in about 150 ms instead of waiting a whole tick. */
const RECHECK_MS = 120;

/**
 * One 250 ms loop for a Zoho frame (the embedded sign-in form, or the same-origin reset page). It
 *  - hands the frame Cove's live colours, so the form follows the user's theme and dark mode,
 *  - sizes `getBox()` to what the frame draws (no dead space, no inner scrollbar) and eases there,
 *  - keeps the frame invisible (data-ready="false" on the box, which components/auth-card.tsx styles) until the document in it carries Cove's sheet
 *    and has drawn: Zoho's own form is white, and the Catalyst SDK swaps in a fresh iframe on every step it navigates,
 *  - reports which step is showing so the card above can say the right thing,
 *  - turns Zoho's slide-in toasts into one notice on Cove's card.
 * The box, not the iframe, owns the height: a fresh iframe is `height: 100%`, which in an auto-height slot is the 150 px default, so sizing the iframe
 * made the card collapse and regrow on every step. `onTick` is for page-specific chores (prefill, watching the recovery page).
 * Same-origin only; a cross-origin hop (contentDocument is null) is shown as it is.
 */
export function useAuthFrame(
  getFrame: () => HTMLIFrameElement | null | undefined,
  onTick: ((frame: HTMLIFrameElement, doc: Document) => void) | undefined,
  getBox: () => HTMLElement | null | undefined,
): { step: AuthStep; notice: FrameNotice | null } {
  const [step, setStep] = useState<AuthStep>("unknown");
  const [notice, setNotice] = useState<FrameNotice | null>(null);
  const getRef = useRef(getFrame);
  getRef.current = getFrame;
  const tickRef = useRef(onTick);
  tickRef.current = onTick;
  const boxRef = useRef(getBox);
  boxRef.current = getBox;

  useEffect(() => {
    let heldUntil = 0;
    let noticeKey = "";
    let blankTicks = 0;
    let doc0: Document | null = null; // the frame document being tracked; a new one starts over
    let waitingSince = 0; // when the box last went hidden; 0 while it is shown
    let heights: HeightState = { applied: null, pending: null };
    let recheck = 0;
    const listening = new Set<HTMLIFrameElement>();
    const leaving = new WeakSet<Window>();

    const setReady = (box: HTMLElement, ready: boolean) => {
      const v = String(ready);
      if (box.dataset["ready"] !== v) box.dataset["ready"] = v;
      waitingSince = ready ? 0 : waitingSince || Date.now();
    };

    const tick = () => {
      const frame = getRef.current();
      const box = boxRef.current();
      if (!frame || !box) return;
      if (!listening.has(frame)) { listening.add(frame); frame.addEventListener("load", tick); }
      let doc: Document | null | undefined;
      try { doc = frame.contentDocument; } catch { doc = null; }
      // null is a cross-origin document (the property does not throw for it): nothing of ours can reach it, so it is shown as it is.
      if (!doc) { setReady(box, true); return; }
      const now = Date.now();
      if (doc !== doc0) {
        doc0 = doc;
        heights = { applied: null, pending: null };
        waitingSince = 0; // the clock restarts for every document
        setReady(box, false);
        // Hide at the moment this document is replaced, before the next one can paint its unstyled self (the poll would only notice up to 250 ms late).
        const win = doc.defaultView;
        if (win && !leaving.has(win)) { leaving.add(win); win.addEventListener("pagehide", () => setReady(box, false)); }
      }
      // The failsafe is checked before any early return below. The empty document a new iframe starts with (about:blank) does not count: the real one is still coming.
      const late = doc.URL !== "about:blank" && waitingSince > 0 && now - waitingSince > REVEAL_FAILSAFE_MS;
      if (!doc.body) { if (late) setReady(box, true); return; } // between documents
      try {
        syncFrameTokens(doc, hostTokenCss());
        const next = detectAuthStep(visibleMarkerIds(doc));
        // A tick with no marker showing (Zoho swapping steps) keeps the last known step for ~2 s, so the title and footer do not flicker.
        blankTicks = next === "unknown" ? blankTicks + 1 : 0;
        const keep = next === "unknown" && blankTicks <= UNKNOWN_HOLD_TICKS;
        setStep((prev) => (prev === next || keep ? prev : next));

        const shown = readFrameNotice(doc);
        if (shown) {
          heldUntil = now + NOTICE_HOLD_MS;
          const key = `${shown.kind}:${shown.text}`;
          if (key !== noticeKey) { noticeKey = key; setNotice(shown); }
        } else if (noticeKey && now > heldUntil) {
          noticeKey = "";
          setNotice(null);
        }

        const h = frameContentHeight(doc);
        // Sized from content only once Cove's sheet is on: Zoho's own blocks stretch to the frame's height, so measuring them would feed back and run away.
        // A late, unthemed document is revealed at the box's current height (below), scrollable, rather than grown.
        if (h > 40 && hasCoveSheet(doc)) {
          const s = settleHeight(heights, h);
          heights = s.state;
          if (s.apply !== null) box.style.height = `${s.apply}px`;
          if (s.recheck) { window.clearTimeout(recheck); recheck = window.setTimeout(tick, RECHECK_MS); }
          setReady(box, true);
        }
        // The frame now fits its content, so a scrolled frame (a short frame once scrolled to a focused field) only hides the top of the form.
        if (doc.defaultView && doc.defaultView.scrollY > 0) doc.defaultView.scrollTo(0, 0);
        tickRef.current?.(frame, doc);
      } catch { /* mid-navigation */ }
      if (late) setReady(box, true); // also when the reading above threw: the failsafe must hold
    };

    tick();
    const id = window.setInterval(tick, 250);
    // The SDK replaces the iframe element when a step navigates: look at once, so the new one is hidden before it paints.
    const swaps = new MutationObserver(tick);
    const box0 = boxRef.current();
    if (box0) swaps.observe(box0, { childList: true, subtree: true });
    return () => {
      window.clearInterval(id);
      window.clearTimeout(recheck);
      swaps.disconnect();
      for (const f of listening) f.removeEventListener("load", tick);
    };
  }, []);

  return { step, notice };
}

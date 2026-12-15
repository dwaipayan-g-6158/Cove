import { useEffect, useRef, useState } from "react";
import { detectAuthStep, type AuthStep } from "./auth-step";
import { frameContentHeight, hostTokenCss, readFrameNotice, syncFrameTokens, visibleMarkerIds, type FrameNotice } from "./auth-frame";

/** How long a Zoho toast stays on Cove's card after Zoho itself hides it. */
const NOTICE_HOLD_MS = 4500;
/** Ticks (250 ms each) a blank frame keeps the last known step before the card falls back to "unknown". */
const UNKNOWN_HOLD_TICKS = 8;

/**
 * One 250 ms loop for a Zoho frame (the embedded sign-in form, or the same-origin reset page). It
 *  - hands the frame Cove's live colours, so the form follows the user's theme and dark mode,
 *  - sizes the frame to what it draws (no dead space, no inner scrollbar),
 *  - reports which step is showing so the card above can say the right thing,
 *  - turns Zoho's slide-in toasts into one notice on Cove's card.
 * `onTick` is for page-specific chores (prefill, watching the recovery page). Same-origin only; a cross-origin hop is skipped quietly.
 */
export function useAuthFrame(
  getFrame: () => HTMLIFrameElement | null | undefined,
  onTick?: (frame: HTMLIFrameElement, doc: Document) => void,
): { step: AuthStep; notice: FrameNotice | null } {
  const [step, setStep] = useState<AuthStep>("unknown");
  const [notice, setNotice] = useState<FrameNotice | null>(null);
  const getRef = useRef(getFrame);
  getRef.current = getFrame;
  const tickRef = useRef(onTick);
  tickRef.current = onTick;

  useEffect(() => {
    let heldUntil = 0;
    let noticeKey = "";
    let blankTicks = 0;
    const listening = new Set<HTMLIFrameElement>();

    const tick = () => {
      const frame = getRef.current();
      if (!frame) return;
      if (!listening.has(frame)) { listening.add(frame); frame.addEventListener("load", tick); }
      let doc: Document | null | undefined;
      try { doc = frame.contentDocument; } catch { return; } // cross-origin hop
      if (!doc?.body) return;
      try {
        syncFrameTokens(doc, hostTokenCss());
        const next = detectAuthStep(visibleMarkerIds(doc));
        // A tick with no marker showing (Zoho swapping steps) keeps the last known step for ~2 s, so the title and footer do not flicker.
        blankTicks = next === "unknown" ? blankTicks + 1 : 0;
        const keep = next === "unknown" && blankTicks <= UNKNOWN_HOLD_TICKS;
        setStep((prev) => (prev === next || keep ? prev : next));

        const shown = readFrameNotice(doc);
        const now = Date.now();
        if (shown) {
          heldUntil = now + NOTICE_HOLD_MS;
          const key = `${shown.kind}:${shown.text}`;
          if (key !== noticeKey) { noticeKey = key; setNotice(shown); }
        } else if (noticeKey && now > heldUntil) {
          noticeKey = "";
          setNotice(null);
        }

        const h = frameContentHeight(doc);
        if (h > 40 && Math.abs(frame.offsetHeight - h) > 1) frame.style.height = `${h}px`;
        // The frame now fits its content, so a scrolled frame (a short frame once scrolled to a focused field) only hides the top of the form.
        if (doc.defaultView && doc.defaultView.scrollY > 0) doc.defaultView.scrollTo(0, 0);
        tickRef.current?.(frame, doc);
      } catch { /* mid-navigation */ }
    };

    tick();
    const id = window.setInterval(tick, 250);
    return () => {
      window.clearInterval(id);
      for (const f of listening) f.removeEventListener("load", tick);
    };
  }, []);

  return { step, notice };
}

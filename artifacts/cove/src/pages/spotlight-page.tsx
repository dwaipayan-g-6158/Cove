import { useEffect, useRef, useState } from "react";
import { SpotlightPanel } from "@/components/spotlight";
import {
  getSpotlightShortcut, hideSpotlight, isDesktop, openShortcutWindow, prettyShortcut, reportSpotlightReady, resizeSpotlight, showMainWindow,
} from "@/lib/desktop";

/** The floating desktop window ("Search and Jump"). Same panel as Ctrl+K in the app. */
export default function SpotlightPage() {
  const [signal, setSignal] = useState(0);
  const [shortcut, setShortcut] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const desktop = isDesktop();

  useEffect(() => {
    reportSpotlightReady();
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    const readShortcut = () => void getSpotlightShortcut().then((s) => setShortcut(s ? prettyShortcut(s) : null)).catch(() => undefined);
    readShortcut();
    const on = () => { setSignal((s) => s + 1); readShortcut(); };
    window.addEventListener("focus", on);
    return () => window.removeEventListener("focus", on);
  }, []);

  // Fit the window to the panel so the empty, transparent part doesn't block clicks.
  useEffect(() => {
    const el = boxRef.current;
    if (!el || !desktop) return;
    let frame = 0;
    let last = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const h = Math.ceil(el.getBoundingClientRect().height);
        // The panel has a fixed height on desktop, so this runs once, not per keystroke.
        if (h && Math.abs(h - last) > 1) {
          last = h;
          void resizeSpotlight(h);
        }
      });
    });
    ro.observe(el);
    return () => { cancelAnimationFrame(frame); ro.disconnect(); };
  }, [desktop]);

  const hide = () => void hideSpotlight();
  return (
    <div ref={boxRef} className="mx-auto w-full max-w-[784px] p-3">
      <SpotlightPanel
        standalone
        focusSignal={signal}
        shortcutLabel={shortcut}
        onOpened={hide}
        onEscape={hide}
        onOpenMainWindow={desktop ? () => void showMainWindow() : undefined}
        onChangeShortcut={desktop ? () => void openShortcutWindow() : undefined}
      />
    </div>
  );
}

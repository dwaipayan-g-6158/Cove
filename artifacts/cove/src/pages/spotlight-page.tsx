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
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Spotlight-style entrance: the panel fades in and settles from a slight zoom/drop.
    const appear = () => {
      const el = boxRef.current;
      if (!el) return;
      el.getAnimations().forEach((a) => a.cancel());
      el.style.opacity = "";
      if (reduced) return;
      el.animate(
        [
          { opacity: 0, transform: "translateY(-6px) scale(0.97)" },
          { opacity: 1, transform: "translateY(0) scale(1)" },
        ],
        { duration: 170, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
      );
    };
    // Hidden while the window is away, so the next show never flashes the old frame.
    const away = () => { if (boxRef.current) boxRef.current.style.opacity = "0"; };
    const on = () => { setSignal((s) => s + 1); readShortcut(); appear(); };
    window.addEventListener("focus", on);
    window.addEventListener("blur", away);
    document.addEventListener("visibilitychange", () => { if (document.hidden) away(); });
    return () => { window.removeEventListener("focus", on); window.removeEventListener("blur", away); };
  }, []);

  // The floating window never scrolls; sub-pixel/DPI rounding of the OS window
  // height must not surface a page-level scrollbar next to the panel.
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prev = [html.style.overflow, body.style.overflow];
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    return () => { html.style.overflow = prev[0]; body.style.overflow = prev[1]; };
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
    <div ref={boxRef} className="mx-auto w-full max-w-[784px] p-3 will-change-[opacity,transform] origin-top">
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

import { useEffect, useState } from "react";
import { SpotlightPanel } from "@/components/spotlight";
import { hideSpotlight } from "@/lib/desktop";

export default function SpotlightPage() {
  const [signal, setSignal] = useState(0);
  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    const on = () => setSignal((s) => s + 1);
    window.addEventListener("focus", on);
    return () => window.removeEventListener("focus", on);
  }, []);
  return (
    <div className="flex min-h-[100dvh] items-start justify-center p-3">
      <SpotlightPanel standalone focusSignal={signal} onOpened={() => void hideSpotlight()} onEscape={() => void hideSpotlight()} />
    </div>
  );
}

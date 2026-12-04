/* Board 05 — Themes carried across every surface: mobile PWA, extension popup, Spotlight. */
import { Command, CornerDownLeft, Home, Inbox, Layers, Plus, Search, Sparkles, Compass, Check } from "lucide-react";
import { AppIcon, DIALS, Favicon, Mark, Thumb, glass, paletteFromTheme, themeById, themeVars, type Mode, type Theme } from "./_shared/design";

const INK = "#0D2930";
const MUTED = "#6A8287";

function Phone({ theme, mode }: { theme: Theme; mode: Mode }) {
  const k = theme[mode];
  const serif = theme.display.includes("Serif");
  return (
    <div className="relative overflow-hidden text-left" style={{ ...themeVars(theme, mode), width: 300, height: 620, borderRadius: 48, background: k.bg, boxShadow: "0 0 0 10px #111, 0 0 0 11px #333, 0 40px 80px -30px rgba(0,0,0,.6)" }}>
      <div className="absolute inset-0" style={{ background: k.wash }} />
      <div className="relative flex h-full flex-col">
        <div className="flex items-center justify-between px-7 pt-3.5 text-[12px] font-semibold"><span>9:41</span><span className="h-6 w-24 rounded-full bg-black" /><span className="flex items-center gap-1"><span className="h-2.5 w-5 rounded-[3px]" style={{ border: "1.5px solid currentColor" }} /></span></div>
        <div className="flex items-center gap-2 px-5 pt-5">
          <AppIcon size={26} palette={paletteFromTheme(theme, mode)} shadow={false} />
          <span className="text-[19px] font-semibold tracking-[-0.04em]">cove</span>
          <span className="ml-auto grid h-9 w-9 place-items-center rounded-full" style={{ ...glass }}><Search size={16} /></span>
        </div>
        <div className="px-5 pt-5">
          <div className="text-[10px] uppercase tracking-[.16em]" style={{ color: "var(--muted)", fontFamily: "'Geist Mono', monospace" }}>Monday</div>
          <div className="mt-1" style={{ fontFamily: theme.display, fontSize: serif ? 34 : 28, fontWeight: serif ? 400 : 700, letterSpacing: "-0.03em", lineHeight: 1 }}>
            Your <span style={{ color: "var(--primary)", fontStyle: theme.displayItalic ? "italic" : "normal" }}>cove</span>
          </div>
        </div>
        <div className="flex gap-1.5 overflow-hidden px-5 pt-4">
          {["Home", "Work", "Design", "Reading"].map((g, i) => (
            <span key={g} className="shrink-0 rounded-full px-3 py-1.5 text-[12px] font-medium" style={{ background: i === 0 ? "var(--text)" : "transparent", color: i === 0 ? "var(--bg)" : "var(--text2)", border: i ? "1px solid var(--line)" : "1px solid transparent" }}>{g}</span>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 px-5 pt-4">
          {DIALS.slice(0, 6).map((d) => (
            <div key={d.title}>
              <div className="aspect-[16/11] overflow-hidden" style={{ borderRadius: "calc(var(--r) * .8)", border: "1px solid var(--line)", boxShadow: "var(--shadow)" }}><Thumb d={d} dark={mode === "dark"} /></div>
              <div className="mt-1.5 flex items-center gap-1.5"><Favicon d={d} size={12} /><span className="truncate text-[11.5px] font-medium">{d.title}</span></div>
            </div>
          ))}
        </div>
        <div className="absolute bottom-[88px] right-5 grid h-14 w-14 place-items-center" style={{ background: "var(--primary)", color: "var(--on-primary)", borderRadius: 18, boxShadow: "0 10px 24px -8px var(--primary)" }}><Plus size={24} strokeWidth={2.4} /></div>
        <div className="absolute inset-x-4 bottom-5 flex items-center justify-around py-2.5" style={{ ...glass, borderRadius: 26 }}>
          {[Home, Inbox, Layers, Compass, Sparkles].map((I, i) => (
            <span key={i} className="grid h-9 w-12 place-items-center rounded-full" style={{ background: i === 0 ? "var(--primary-soft)" : undefined, color: i === 0 ? "var(--primary)" : "var(--muted)" }}><I size={18} /></span>
          ))}
        </div>
      </div>
    </div>
  );
}

function Popup({ theme, mode }: { theme: Theme; mode: Mode }) {
  const k = theme[mode];
  return (
    <div style={{ ...themeVars(theme, mode), width: 360, borderRadius: 20, background: k.surface, border: `1px solid ${k.line}`, boxShadow: "0 30px 60px -24px rgba(0,0,0,.45)" }} className="overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3" style={{ borderBottom: "1px solid var(--line)" }}>
        <Mark size={20} color={k.text} pearl={k.accent} />
        <span className="text-[16px] font-semibold tracking-[-0.04em]">cove</span>
        <span className="ml-auto flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-semibold" style={{ background: "var(--primary-soft)", color: "var(--primary)" }}><Check size={12} strokeWidth={3} /> Saved</span>
      </div>
      <div className="p-4">
        <div className="flex gap-3">
          <div className="h-16 w-24 shrink-0 overflow-hidden rounded-xl" style={{ border: "1px solid var(--line)" }}><Thumb d={DIALS[3]} dark={mode === "dark"} /></div>
          <div className="min-w-0">
            <div className="text-[14px] font-semibold leading-snug">{DIALS[3].title}</div>
            <div className="mt-1 text-[12px]" style={{ color: "var(--muted)" }}>{DIALS[3].domain}</div>
          </div>
        </div>
        <div className="mt-4 text-[11px] uppercase tracking-[.14em]" style={{ color: "var(--muted)", fontFamily: "'Geist Mono', monospace" }}>Group</div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {["Home", "Work", "Design", "Reading"].map((g, i) => (
            <span key={g} className="rounded-full px-3 py-1 text-[12.5px] font-medium" style={{ background: i === 2 ? "var(--primary)" : "var(--surface2)", color: i === 2 ? "var(--on-primary)" : "var(--text2)" }}>{g}</span>
          ))}
        </div>
        <button className="mt-4 w-full py-2.5 text-[13.5px] font-semibold" style={{ background: "var(--primary)", color: "var(--on-primary)", borderRadius: 999 }}>Done</button>
      </div>
    </div>
  );
}

function Spotlight({ theme, mode }: { theme: Theme; mode: Mode }) {
  const k = theme[mode];
  return (
    <div className="relative overflow-hidden" style={{ ...themeVars(theme, mode), width: 640, height: 400, borderRadius: 24, background: k.bg }}>
      <div className="absolute inset-0" style={{ background: k.wash, filter: "blur(8px)", opacity: 0.9 }} />
      <div className="absolute inset-x-10 top-10" style={{ ...glass, background: "color-mix(in srgb, var(--surface) 86%, transparent)", borderRadius: 22, boxShadow: "inset 0 1px 0 var(--glass-edge), 0 40px 80px -30px rgba(0,0,0,.6)" }}>
        <div className="flex items-center gap-3 px-5 py-4" style={{ borderBottom: "1px solid var(--line)" }}>
          <Search size={18} style={{ color: "var(--primary)" }} />
          <span className="text-[17px]">material col<span className="animate-pulse" style={{ color: "var(--primary)" }}>|</span></span>
          <kbd className="ml-auto flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-mono text-[10px]" style={{ border: "1px solid var(--line)", color: "var(--muted)" }}><Command size={10} />K</kbd>
        </div>
        <div className="p-2">
          {[DIALS[2], DIALS[3], DIALS[9]].map((d, i) => (
            <div key={d.title} className="flex items-center gap-3 rounded-2xl px-3 py-2.5" style={{ background: i === 0 ? "var(--primary-soft)" : undefined }}>
              <Favicon d={d} size={22} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-medium">{d.title}</div>
                <div className="text-[11.5px]" style={{ color: "var(--muted)" }}>{d.domain}</div>
              </div>
              {i === 0 && <CornerDownLeft size={14} style={{ color: "var(--primary)" }} />}
            </div>
          ))}
          <div className="mt-1 flex items-center gap-3 rounded-2xl px-3 py-2.5" style={{ color: "var(--text2)" }}>
            <span className="grid h-[22px] w-[22px] place-items-center rounded-md" style={{ background: "var(--surface2)" }}>◐</span>
            <span className="text-[13.5px]">Theme: switch to <b>Bloom</b></span>
            <span className="ml-auto text-[11px]" style={{ color: "var(--muted)" }}>Command</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Surfaces() {
  const lagoon = themeById("lagoon"), aurora = themeById("aurora"), paper = themeById("paper"), bloom = themeById("bloom"), grove = themeById("grove"), sakura = themeById("sakura");
  return (
    <div className="min-h-screen w-[1600px] px-20 pb-24 pt-16" style={{ background: "#F4F6F5", fontFamily: "'Geist', system-ui, sans-serif", color: INK }}>
      <div className="font-mono text-[12px] uppercase tracking-[.18em]" style={{ color: MUTED }}>Cove 2.0 · Surfaces · Board 05 of 05</div>
      <h1 className="mt-4 text-[64px] font-semibold leading-[.95] tracking-[-0.055em]">
        One theme, <span style={{ fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontWeight: 400, color: "#126E76" }}>everywhere</span> you save.
      </h1>
      <p className="mt-5 max-w-[760px] text-[16px] leading-relaxed" style={{ color: MUTED }}>
        The theme lives in your account settings, so the PWA, desktop app, browser extension popup, new-tab page and Spotlight all pick it up.
        Mobile gets a Material-style bottom bar + FAB; desktop keeps the sidebar.
      </p>

      <div className="mt-14 flex items-start justify-between">
        <div className="text-center"><Phone theme={lagoon} mode="light" /><div className="mt-6 text-[13px] font-semibold">Lagoon · light</div></div>
        <div className="text-center"><Phone theme={aurora} mode="dark" /><div className="mt-6 text-[13px] font-semibold">Aurora · dark</div></div>
        <div className="text-center"><Phone theme={bloom} mode="light" /><div className="mt-6 text-[13px] font-semibold">Bloom · light</div></div>
        <div className="text-center"><Phone theme={paper} mode="dark" /><div className="mt-6 text-[13px] font-semibold">Paper · dark</div></div>
      </div>

      <div className="mt-20 text-[22px] font-semibold tracking-[-0.02em]">Extension popup</div>
      <div className="mt-6 flex gap-8">
        <Popup theme={grove} mode="light" />
        <Popup theme={sakura} mode="dark" />
        <Popup theme={themeById("graphite")} mode="dark" />
      </div>

      <div className="mt-20 text-[22px] font-semibold tracking-[-0.02em]">Spotlight — with a theme command</div>
      <div className="mt-6 flex gap-8">
        <Spotlight theme={aurora} mode="dark" />
        <Spotlight theme={paper} mode="light" />
      </div>
    </div>
  );
}

export default Surfaces;

/* Cove 2.0 — redesigned Home screen, rendered for any theme + mode. */
import {
  Archive, BookOpen, Compass, HeartPulse, Home as HomeIcon, Inbox, Layers, LayoutGrid, List, Plus, Search, Settings2,
  Sparkles, SunMoon, ChevronsUpDown, History, Download, Rows3, Palette, Command,
} from "lucide-react";
import type { ReactNode } from "react";
import { AppIcon, DIALS, Favicon, Thumb, glass, paletteFromTheme, themeVars, type Mode, type Theme } from "./design";

const NAV = [
  { icon: HomeIcon, label: "Home", active: true },
  { icon: Inbox, label: "Inbox", badge: "4" },
  { icon: BookOpen, label: "Library" },
  { icon: Layers, label: "Collections" },
  { icon: Compass, label: "Rediscover" },
  { icon: HeartPulse, label: "Health" },
  { icon: Sparkles, label: "Assistant" },
];
const TOOLS = [
  { icon: Download, label: "Import & export" },
  { icon: History, label: "Restore points" },
  { icon: Settings2, label: "Settings" },
];

function NavRow({ icon: I, label, active, badge }: { icon: typeof HomeIcon; label: string; active?: boolean; badge?: string }) {
  return (
    <div
      className="flex items-center gap-3 px-3 py-[7px] text-[13.5px]"
      style={{
        borderRadius: "calc(var(--r) * .6)",
        background: active ? "var(--primary-soft)" : "transparent",
        color: active ? "var(--primary)" : "var(--text2)",
        fontWeight: active ? 600 : 500,
      }}
    >
      <I size={17} strokeWidth={active ? 2.2 : 1.8} />
      <span className="flex-1">{label}</span>
      {badge && <span className="rounded-full px-1.5 text-[10.5px] font-semibold" style={{ background: "var(--primary)", color: "var(--on-primary)" }}>{badge}</span>}
    </div>
  );
}

export function Sidebar({ theme, mode, footer }: { theme: Theme; mode: Mode; footer?: ReactNode }) {
  return (
    <aside className="flex h-full w-[248px] shrink-0 flex-col gap-1 px-3 pb-3 pt-5" style={{ borderRight: "1px solid var(--line)", background: "color-mix(in srgb, var(--surface) 45%, transparent)", backdropFilter: "blur(30px)" }}>
      <div className="mb-5 flex items-center gap-2.5 px-2">
        <AppIcon size={30} palette={paletteFromTheme(theme, mode)} shadow={false} />
        <span style={{ fontWeight: 650, fontSize: 21, letterSpacing: "-0.04em", fontFamily: "'Geist', system-ui" }}>cove</span>
        <span className="ml-auto rounded-md px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: "var(--primary-soft)", color: "var(--primary)" }}>2.0</span>
      </div>
      <div className="mb-3 flex items-center gap-2.5 px-2 py-2" style={{ ...glass, borderRadius: "calc(var(--r) * .7)" }}>
        <span className="grid h-7 w-7 place-items-center rounded-lg text-[13px]" style={{ background: "var(--primary)", color: "var(--on-primary)" }}>
          <HomeIcon size={14} />
        </span>
        <div className="flex-1 leading-tight">
          <div className="text-[10px] uppercase tracking-[.12em]" style={{ color: "var(--muted)" }}>Workspace</div>
          <div className="text-[13px] font-semibold">Personal</div>
        </div>
        <ChevronsUpDown size={14} style={{ color: "var(--muted)" }} />
      </div>
      <div className="mb-4 flex items-center gap-2 px-3 py-2 text-[13px]" style={{ ...glass, borderRadius: "calc(var(--r) * .7)", color: "var(--muted)" }}>
        <Search size={15} />
        <span className="flex-1">Search or jump to…</span>
        <kbd className="flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-mono text-[10px]" style={{ border: "1px solid var(--line)" }}><Command size={10} />K</kbd>
      </div>
      {NAV.map((n) => <NavRow key={n.label} {...n} />)}
      <div className="mb-1 mt-5 px-3 text-[10.5px] uppercase tracking-[.14em]" style={{ color: "var(--muted)", fontFamily: "'Geist Mono', monospace" }}>Harbor</div>
      {TOOLS.map((n) => <NavRow key={n.label} {...n} />)}
      <div className="mt-auto">
        {footer ?? (
          <div className="flex items-center gap-2.5 px-2 py-2" style={{ borderRadius: "calc(var(--r) * .7)" }}>
            <span className="grid h-8 w-8 place-items-center rounded-full text-[12px] font-semibold" style={{ background: "linear-gradient(135deg, var(--accent), var(--primary))", color: "#fff" }}>DU</span>
            <div className="flex-1 leading-tight">
              <div className="text-[13px] font-semibold">Dev User</div>
              <div className="text-[11px]" style={{ color: "var(--muted)" }}>dev@localhost</div>
            </div>
            <span className="grid h-8 w-8 place-items-center rounded-full" title="Theme" style={{ border: "1px solid var(--line)", color: "var(--text2)" }}>
              <SunMoon size={15} />
            </span>
          </div>
        )}
      </div>
    </aside>
  );
}

export function HomeScreen({ theme, mode, width = 1440, height = 900, showThemeChip = true }: { theme: Theme; mode: Mode; width?: number; height?: number; showThemeChip?: boolean }) {
  const k = theme[mode];
  const italic = theme.displayItalic;
  const serifDisplay = theme.display.includes("Serif");
  return (
    <div className="relative flex overflow-hidden" style={{ ...themeVars(theme, mode), width, height, background: k.bg }}>
      <div className="pointer-events-none absolute inset-0" style={{ background: k.wash }} />
      <div className="relative flex h-full w-full">
        <Sidebar theme={theme} mode={mode} />
        <main className="flex-1 overflow-hidden px-10 py-9">
          <div className="flex items-end gap-4">
            <div>
              <div className="text-[11px] uppercase tracking-[.16em]" style={{ color: "var(--muted)", fontFamily: "'Geist Mono', monospace" }}>Monday, November 30</div>
              <h1 className="mt-1.5 leading-none" style={{ fontFamily: theme.display, fontSize: serifDisplay ? 50 : 40, fontWeight: serifDisplay ? 400 : 700, letterSpacing: serifDisplay ? "-0.02em" : "-0.04em" }}>
                Good evening, <span style={{ fontStyle: italic ? "italic" : "normal", color: "var(--primary)" }}>Dev</span>
              </h1>
            </div>
            <div className="ml-auto flex items-center gap-2">
              {showThemeChip && (
                <div className="flex items-center gap-2 px-3 py-2 text-[12.5px] font-medium" style={{ ...glass, borderRadius: 999, color: "var(--text2)" }}>
                  <Palette size={14} style={{ color: "var(--primary)" }} />
                  {theme.name} · {mode === "dark" ? "Dark" : "Light"}
                </div>
              )}
              <div className="flex items-center gap-0.5 p-1" style={{ ...glass, borderRadius: 999 }}>
                {[LayoutGrid, Rows3, List].map((I, i) => (
                  <span key={i} className="grid h-7 w-8 place-items-center rounded-full" style={{ background: i === 0 ? "var(--surface)" : "transparent", color: i === 0 ? "var(--text)" : "var(--muted)", boxShadow: i === 0 ? "0 1px 3px rgba(0,0,0,.12)" : undefined }}>
                    <I size={15} />
                  </span>
                ))}
              </div>
              <button className="flex items-center gap-1.5 px-4 py-2.5 text-[13.5px] font-semibold" style={{ background: "var(--primary)", color: "var(--on-primary)", borderRadius: 999, boxShadow: "0 6px 18px -6px var(--primary)" }}>
                <Plus size={16} strokeWidth={2.4} /> Save link
              </button>
            </div>
          </div>

          <div className="mt-7 flex items-center gap-1.5">
            {[
              { n: "Home", c: 10, a: true }, { n: "Work", c: 24 }, { n: "Design", c: 18 }, { n: "Reading", c: 41 }, { n: "Watch later", c: 7 },
            ].map((g) => (
              <span key={g.n} className="flex items-center gap-2 px-3.5 py-1.5 text-[13px] font-medium" style={{
                borderRadius: 999,
                background: g.a ? "var(--text)" : "transparent",
                color: g.a ? "var(--bg)" : "var(--text2)",
                border: g.a ? "1px solid transparent" : "1px solid var(--line)",
              }}>
                {g.n}<span className="text-[11px]" style={{ opacity: 0.6 }}>{g.c}</span>
              </span>
            ))}
            <span className="flex items-center gap-1 px-3 py-1.5 text-[13px]" style={{ color: "var(--muted)" }}><Plus size={14} /> Group</span>
            <div className="ml-auto flex items-center gap-2 text-[12px]" style={{ color: "var(--muted)" }}>
              <Archive size={13} /> 4 links need a look in Health
            </div>
          </div>

          <div className="mt-6 grid grid-cols-5 gap-5">
            {DIALS.map((d, i) => (
              <div key={d.title} className="group">
                <div className="relative aspect-[16/10] overflow-hidden" style={{ borderRadius: "var(--r)", border: "1px solid var(--line)", boxShadow: i === 1 ? "0 0 0 3px var(--primary-soft), var(--shadow)" : "var(--shadow)", transform: i === 1 ? "translateY(-3px)" : undefined }}>
                  <Thumb d={d} dark={mode === "dark"} />
                  <span className="absolute left-2 top-2 grid h-5 min-w-5 place-items-center rounded-md px-1 text-[10px] font-semibold" style={{ ...glass, color: "var(--text2)" }}>{i < 9 ? i + 1 : ""}</span>
                </div>
                <div className="mt-2.5 flex items-center gap-2 px-0.5">
                  <Favicon d={d} size={16} />
                  <span className="truncate text-[13px] font-medium">{d.title}</span>
                </div>
                <div className="mt-0.5 px-0.5 pl-6 text-[11.5px]" style={{ color: "var(--muted)" }}>{d.visits}</div>
              </div>
            ))}
          </div>

          <div className="mt-8 flex items-center justify-center gap-5 text-[12px]" style={{ color: "var(--muted)" }}>
            {[["1–9", "open"], ["⌘V", "paste to save"], ["T", "switch theme"], ["?", "all shortcuts"]].map(([k2, l]) => (
              <span key={l} className="flex items-center gap-1.5">
                <kbd className="rounded-md px-1.5 py-0.5 font-mono text-[10.5px]" style={{ border: "1px solid var(--line)", background: "var(--surface)" }}>{k2}</kbd>{l}
              </span>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}

/** Renders a full-size screen scaled into a box. */
export function Scaled({ children, w = 1440, h = 900, scale }: { children: ReactNode; w?: number; h?: number; scale: number }) {
  return (
    <div style={{ width: w * scale, height: h * scale, overflow: "hidden", position: "relative" }}>
      <div style={{ width: w, height: h, transform: `scale(${scale})`, transformOrigin: "top left" }}>{children}</div>
    </div>
  );
}

/* Board 01 — Cove 2.0 brand identity: logo concepts, construction, icon system, platform contexts. */
import { Check, Chrome, Search, X } from "lucide-react";
import type { ReactNode } from "react";
import { AppIcon, BRAND, LegacyIcon, Mark, MarkShape, SQUIRCLE, THEMES, paletteFromTheme, type Concept } from "./_shared/design";

const INK = "#0D2930";
const MUTED = "#6A8287";

function Section({ n, title, sub, children }: { n: string; title: string; sub: string; children: ReactNode }) {
  return (
    <section className="mt-20">
      <div className="flex items-baseline gap-4">
        <span className="font-mono text-[12px] tracking-[.16em]" style={{ color: MUTED }}>{n}</span>
        <h2 className="text-[30px] font-semibold tracking-[-0.03em]" style={{ color: INK }}>{title}</h2>
      </div>
      <p className="mt-1.5 max-w-[760px] pl-10 text-[15px] leading-relaxed" style={{ color: MUTED }}>{sub}</p>
      <div className="mt-8">{children}</div>
    </section>
  );
}

function Panel({ children, dark = false, className = "", style }: { children: ReactNode; dark?: boolean; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={`rounded-[28px] ${className}`} style={{ background: dark ? "#071318" : "#FFFFFF", border: dark ? "1px solid rgba(255,255,255,.06)" : "1px solid rgba(13,41,48,.07)", boxShadow: "0 1px 2px rgba(13,41,48,.04), 0 20px 50px -24px rgba(13,41,48,.18)", ...style }}>
      {children}
    </div>
  );
}

const CONCEPTS: { id: Concept; name: string; idea: string; pros: string; pick?: boolean }[] = [
  { id: "haven", name: "A · Haven", idea: "A sheltering arc — the cove — cradling a pearl: the one thing you chose to keep.", pros: "Reads as a “C” at 16px · one stroke, one dot · works as a loading spinner", pick: true },
  { id: "tideline", name: "B · Tideline", idea: "A bookmark ribbon carrying a gentle tide. Literal, instantly says “saved”.", pros: "Clear category signal · great for the extension toolbar" },
  { id: "inlet", name: "C · Inlet", idea: "A disc with a bay carved out, a pearl resting in the opening. Abstract, premium.", pros: "Distinctive silhouette · strongest at large sizes" },
];

export function BrandIdentity() {
  return (
    <div className="min-h-screen w-[1600px] px-20 pb-24 pt-16" style={{ background: "#F4F6F5", fontFamily: "'Geist', system-ui, sans-serif", color: INK }}>
      {/* Hero */}
      <div className="flex items-start gap-12">
        <div className="flex-1">
          <div className="font-mono text-[12px] uppercase tracking-[.18em]" style={{ color: MUTED }}>Cove 2.0 · Brand identity · Board 01 of 05</div>
          <h1 className="mt-4 text-[76px] font-semibold leading-[.95] tracking-[-0.055em]">
            A quieter mark<br />for a calmer <span style={{ fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontWeight: 400, color: "#126E76" }}>harbor</span>.
          </h1>
          <p className="mt-6 max-w-[620px] text-[17px] leading-relaxed" style={{ color: MUTED }}>
            The current logo is a tiny illustration — sun, sea, two waves and a gradient. It blurs to mush at 16px and fights every theme.
            The new identity reduces Cove to one gesture: <b style={{ color: INK }}>shelter + the thing you kept</b>.
          </p>
        </div>
        <Panel className="flex items-center gap-10 px-12 py-10">
          <div className="text-center">
            <LegacyIcon size={120} />
            <div className="mt-4 text-[12px] font-medium" style={{ color: MUTED }}>Today</div>
          </div>
          <div className="text-[28px]" style={{ color: MUTED }}>→</div>
          <div className="text-center">
            <AppIcon size={124} />
            <div className="mt-4 text-[12px] font-semibold" style={{ color: "#126E76" }}>Cove 2.0</div>
          </div>
        </Panel>
      </div>

      {/* Concepts */}
      <Section n="01" title="Three directions" sub="Explored in parallel, judged at 16px first, 1024px last. Recommendation: A · Haven. B and C are shown so you can redirect.">
        <div className="grid grid-cols-3 gap-6">
          {CONCEPTS.map((c) => (
            <Panel key={c.id} className="relative overflow-hidden p-8" style={c.pick ? { boxShadow: "0 0 0 2px #126E76, 0 24px 60px -24px rgba(18,110,118,.45)" } : undefined}>
              {c.pick && <span className="absolute right-6 top-6 flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold text-white" style={{ background: "#126E76" }}><Check size={12} strokeWidth={3} /> Recommended</span>}
              <div className="flex items-end gap-5">
                <AppIcon size={112} concept={c.id} />
                <AppIcon size={56} concept={c.id} variant="dark" />
                <AppIcon size={32} concept={c.id} />
                <AppIcon size={16} concept={c.id} shadow={false} />
              </div>
              <div className="mt-7 text-[20px] font-semibold tracking-[-0.02em]">{c.name}</div>
              <p className="mt-2 text-[14.5px] leading-relaxed" style={{ color: MUTED }}>{c.idea}</p>
              <div className="mt-5 rounded-2xl px-4 py-3 text-[13px] leading-relaxed" style={{ background: "#EEF4F3", color: "#36545B" }}>{c.pros}</div>
              <div className="mt-5 flex items-center gap-3">
                <Mark concept={c.id} size={28} color={INK} pearl="#EF8659" />
                <span className="text-[26px] font-semibold tracking-[-0.045em]">cove</span>
              </div>
            </Panel>
          ))}
        </div>
      </Section>

      {/* Construction */}
      <Section n="02" title="Haven — construction" sub="Built on a 100-unit grid. A 28u arc with a 14.5u stroke opens at ±48° to the east — the mouth of the bay. The pearl sits on the optical centre, not the geometric one, so the mark feels balanced in a squircle.">
        <div className="grid grid-cols-[1.25fr_1fr] gap-6">
          <Panel className="grid place-items-center p-10">
            <svg viewBox="-10 -10 120 120" width={520} height={520}>
              <defs>
                <pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="#126E76" strokeOpacity=".09" strokeWidth=".3" /></pattern>
              </defs>
              <rect x="0" y="0" width="100" height="100" fill="url(#grid)" />
              <path d={SQUIRCLE} fill="none" stroke="#126E76" strokeOpacity=".3" strokeDasharray="1.2 1.2" strokeWidth=".35" />
              <rect x="19" y="19" width="62" height="62" fill="none" stroke="#EF8659" strokeOpacity=".45" strokeWidth=".3" strokeDasharray="1 1" />
              <svg x="19" y="19" width="62" height="62" viewBox="0 0 100 100">
                <MarkShape concept="haven" color="#0D2930" pearl="#EF8659" />
                <circle cx="50" cy="50" r="28" fill="none" stroke="#fff" strokeWidth=".5" strokeDasharray="1.4 1.4" />
                <line x1="50" y1="50" x2="71.2" y2="31.4" stroke="#fff" strokeWidth=".5" />
                <line x1="50" y1="50" x2="71.2" y2="68.6" stroke="#fff" strokeWidth=".5" />
                <circle cx="50" cy="50" r="1.4" fill="#fff" />
              </svg>
              <text x="83" y="17" fontSize="3" fill="#EF8659" fontFamily="Geist Mono">62u live area</text>
              <text x="2" y="106" fontSize="3" fill="#126E76" fontFamily="Geist Mono">100u squircle · superellipse n≈5</text>
            </svg>
          </Panel>
          <div className="grid gap-6">
            <Panel className="p-8">
              <div className="text-[13px] font-semibold uppercase tracking-[.12em]" style={{ color: MUTED }}>Colour</div>
              <div className="mt-5 grid grid-cols-4 gap-3">
                {[["Deep Lagoon", "#0B4A5A"], ["Lagoon", "#1E8F93"], ["Pearl", "#FFB088"], ["Harbor Ink", "#0D2930"]].map(([n, c]) => (
                  <div key={n}>
                    <div className="h-20 rounded-2xl" style={{ background: c, border: "1px solid rgba(0,0,0,.05)" }} />
                    <div className="mt-2 text-[13px] font-semibold">{n}</div>
                    <div className="font-mono text-[11px]" style={{ color: MUTED }}>{c}</div>
                  </div>
                ))}
              </div>
            </Panel>
            <Panel className="p-8">
              <div className="text-[13px] font-semibold uppercase tracking-[.12em]" style={{ color: MUTED }}>Wordmark</div>
              <div className="mt-5 flex items-center gap-4">
                <AppIcon size={56} />
                <span className="text-[64px] font-semibold leading-none tracking-[-0.06em]">cove</span>
              </div>
              <p className="mt-4 text-[13.5px] leading-relaxed" style={{ color: MUTED }}>Geist Semibold, −6% tracking, lowercase. Friendly, never shouty — the “c” echoes the Haven arc. Lockup gap = 0.36 × icon.</p>
              <div className="mt-5 flex items-center gap-6">
                <div className="flex items-center gap-2"><Mark size={20} color={INK} pearl="#EF8659" /><span className="text-[20px] font-semibold tracking-[-0.045em]">cove</span></div>
                <div className="flex items-center gap-2 rounded-xl px-3 py-2" style={{ background: "#0D2930" }}><Mark size={20} color="#fff" pearl="#FFB088" /><span className="text-[20px] font-semibold tracking-[-0.045em] text-white">cove</span></div>
                <div className="flex items-center gap-2 rounded-xl px-3 py-2" style={{ background: "#FFB088" }}><Mark size={20} color="#0D2930" pearl="#0D2930" /><span className="text-[20px] font-semibold tracking-[-0.045em]" style={{ color: INK }}>cove</span></div>
              </div>
            </Panel>
          </div>
        </div>
      </Section>

      {/* Icon system */}
      <Section n="03" title="One icon, every platform appearance" sub="iOS 18 / macOS Tahoe appearances (Default · Dark · Tinted · Clear) and Android 13+ themed icons. The in-app icon also follows the active Cove theme.">
        <div className="grid grid-cols-[1fr_1fr] gap-6">
          <Panel className="overflow-hidden p-0">
            <div className="grid grid-cols-4">
              {([
                ["Default", "default", "linear-gradient(160deg,#BFE3F2,#F6D3C2)"],
                ["Dark", "dark", "linear-gradient(160deg,#0D1B24,#1E2A35)"],
                ["Tinted", "tinted", "linear-gradient(160deg,#2B2220,#3B2B26)"],
                ["Clear", "clear", "linear-gradient(160deg,#5D8FB8,#C38BA8)"],
              ] as const).map(([n, v, bg]) => (
                <div key={n} className="flex flex-col items-center gap-4 py-10" style={{ background: bg }}>
                  <AppIcon size={96} variant={v} />
                  <span className="text-[12.5px] font-semibold" style={{ color: v === "default" ? INK : "rgba(255,255,255,.85)" }}>{n}</span>
                </div>
              ))}
            </div>
            <div className="px-6 py-4 text-[12.5px]" style={{ color: MUTED }}>Apple · glyph keeps a single layer so the system can tint it; the pearl becomes a lighter tone in Tinted.</div>
          </Panel>
          <Panel className="overflow-hidden p-0">
            <div className="grid grid-cols-3">
              <div className="flex flex-col items-center gap-4 py-10" style={{ background: "#ECEFF1" }}>
                <AppIcon size={96} shape="circle" />
                <span className="text-[12.5px] font-semibold">Adaptive</span>
              </div>
              <div className="flex flex-col items-center gap-4 py-10" style={{ background: "#E3EDEB" }}>
                <AppIcon size={96} shape="circle" variant="themed" shadow={false} />
                <span className="text-[12.5px] font-semibold">Themed (Material You)</span>
              </div>
              <div className="flex flex-col items-center gap-4 py-10" style={{ background: "#FFFFFF" }}>
                <Mark size={96} color={INK} pearl={INK} />
                <span className="text-[12.5px] font-semibold">Monochrome</span>
              </div>
            </div>
            <div className="px-6 py-4 text-[12.5px]" style={{ color: MUTED }}>Google · 108dp adaptive layer, 66dp safe zone; monochrome layer drives Android themed icons.</div>
          </Panel>
        </div>
        <Panel className="mt-6 p-8">
          <div className="flex items-center justify-between">
            <div className="text-[13px] font-semibold uppercase tracking-[.12em]" style={{ color: MUTED }}>Follows your Cove theme</div>
            <div className="text-[12.5px]" style={{ color: MUTED }}>Optional: Settings → Appearance → “Match app icon to theme” (desktop + PWA)</div>
          </div>
          <div className="mt-6 flex items-end justify-between">
            {THEMES.map((t) => (
              <div key={t.id} className="flex flex-col items-center gap-3">
                <AppIcon size={88} palette={paletteFromTheme(t)} />
                <span className="text-[13px] font-medium">{t.name}</span>
              </div>
            ))}
          </div>
        </Panel>
      </Section>

      {/* Scale */}
      <Section n="04" title="Size ladder" sub="Hinted variants below 24px: the stroke thickens to 16u and the pearl grows 10% so it survives favicon rendering.">
        <Panel className="flex items-end gap-12 px-12 py-10">
          {[1024 / 6, 128, 64, 48, 32, 24, 16].map((s) => (
            <div key={s} className="flex flex-col items-center gap-3">
              <AppIcon size={Math.round(s)} shadow={s > 24} />
              <span className="font-mono text-[11px]" style={{ color: MUTED }}>{s > 128 ? "1024" : s}px</span>
            </div>
          ))}
          <div className="ml-auto flex flex-col items-center gap-3">
            <div className="flex items-end gap-4">
              <LegacyIcon size={32} />
              <LegacyIcon size={16} />
            </div>
            <span className="font-mono text-[11px]" style={{ color: MUTED }}>today at 32 / 16</span>
          </div>
        </Panel>
      </Section>

      {/* In context */}
      <Section n="05" title="In context" sub="Browser tab, extension toolbar, macOS dock, Windows taskbar, and the PWA splash.">
        <div className="grid grid-cols-2 gap-6">
          {/* Browser */}
          <Panel className="overflow-hidden p-0">
            <div className="flex items-end gap-1 px-3 pt-3" style={{ background: "#DEE3E6" }}>
              <div className="flex w-[230px] items-center gap-2 rounded-t-xl bg-white px-3 py-2 text-[12.5px]">
                <AppIcon size={16} shadow={false} /> <span className="flex-1 truncate">Cove — Home</span><X size={12} style={{ color: MUTED }} />
              </div>
              <div className="flex w-[200px] items-center gap-2 px-3 py-2 text-[12.5px]" style={{ color: "#555" }}>
                <span className="h-4 w-4 rounded bg-[#5865F2]" /> <span className="truncate">Linear</span>
              </div>
            </div>
            <div className="flex items-center gap-3 bg-white px-4 py-2.5" style={{ borderBottom: "1px solid #eee" }}>
              <div className="flex flex-1 items-center gap-2 rounded-full px-4 py-1.5 text-[12.5px]" style={{ background: "#F1F3F4", color: "#555" }}><Search size={13} /> cove.app/home</div>
              <div className="relative">
                <span className="grid h-8 w-8 place-items-center rounded-full" style={{ background: "#E3F1F0" }}><AppIcon size={18} shadow={false} /></span>
                <span className="absolute -right-0.5 -top-0.5 rounded-full px-1 text-[9px] font-bold text-white" style={{ background: "#EF8659" }}>+1</span>
              </div>
              <Chrome size={18} style={{ color: "#888" }} />
            </div>
            <div className="relative h-[200px]" style={{ background: "linear-gradient(180deg,#F7F5F0,#EEF4F4)" }}>
              <div className="absolute right-6 top-3 w-[260px] rounded-2xl bg-white p-4" style={{ boxShadow: "0 20px 40px -12px rgba(0,0,0,.25)" }}>
                <div className="flex items-center gap-2"><Mark size={18} color={INK} pearl="#EF8659" /><span className="text-[15px] font-semibold tracking-[-0.03em]">cove</span><span className="ml-auto text-[11px] font-medium" style={{ color: "#126E76" }}>Saved ✓</span></div>
                <div className="mt-3 rounded-xl px-3 py-2 text-[12.5px]" style={{ background: "#EEF4F3" }}>Material 3 — Color system</div>
                <div className="mt-2 flex gap-1.5 text-[11px]">
                  {["Design", "Reading"].map((g, i) => <span key={g} className="rounded-full px-2.5 py-1" style={{ background: i === 0 ? "#126E76" : "#EEF4F3", color: i === 0 ? "#fff" : INK }}>{g}</span>)}
                </div>
              </div>
            </div>
          </Panel>
          {/* Dock + taskbar */}
          <div className="grid gap-6">
            <Panel className="relative h-[190px] overflow-hidden p-0" style={{ background: "linear-gradient(135deg,#3E6D8E,#B07AA1 60%,#E6A57E)" }}>
              <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-end gap-3 rounded-[26px] px-4 py-3" style={{ background: "rgba(255,255,255,.28)", backdropFilter: "blur(30px)", border: "1px solid rgba(255,255,255,.35)" }}>
                {["#3B82F6", "#22C55E", "#F59E0B"].map((c) => <span key={c} className="h-14 w-14 rounded-[16px]" style={{ background: c, boxShadow: "0 4px 10px rgba(0,0,0,.2)" }} />)}
                <div className="relative -translate-y-2"><AppIcon size={68} /><span className="absolute -bottom-2.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-white" /></div>
                {["#EF4444", "#A855F7"].map((c) => <span key={c} className="h-14 w-14 rounded-[16px]" style={{ background: c, boxShadow: "0 4px 10px rgba(0,0,0,.2)" }} />)}
              </div>
              <span className="absolute left-5 top-4 text-[12px] font-semibold text-white/90">macOS dock</span>
            </Panel>
            <Panel dark className="relative h-[120px] overflow-hidden p-0" style={{ background: "linear-gradient(135deg,#0B2540,#16324F)" }}>
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 py-2.5" style={{ background: "rgba(32,32,32,.82)", backdropFilter: "blur(30px)" }}>
                {["#0078D4", "#E6A100", "#2B88D8"].map((c) => <span key={c} className="h-8 w-8 rounded-md" style={{ background: c }} />)}
                <span className="grid h-10 w-10 place-items-center rounded-md" style={{ background: "rgba(255,255,255,.1)" }}><AppIcon size={28} shadow={false} /></span>
                <span className="h-8 w-8 rounded-md bg-[#7A5AF8]" />
              </div>
              <span className="absolute left-5 top-4 text-[12px] font-semibold text-white/80">Windows taskbar</span>
            </Panel>
          </div>
          {/* Splash */}
          <Panel className="col-span-2 flex items-center gap-10 overflow-hidden p-0">
            {(["#F7F5F0", "#071318"] as const).map((bg, i) => (
              <div key={bg} className="flex flex-1 flex-col items-center justify-center gap-5 py-14" style={{ background: i ? "radial-gradient(600px 300px at 50% 0%, rgba(32,150,150,.35), transparent 70%), #071318" : "radial-gradient(600px 300px at 50% 0%, #FAD9C3, transparent 70%), #F7F5F0" }}>
                <AppIcon size={88} />
                <div className="text-[30px] font-semibold tracking-[-0.05em]" style={{ color: i ? "#E2F0F0" : INK }}>cove</div>
                <div className="h-1 w-24 overflow-hidden rounded-full" style={{ background: i ? "rgba(255,255,255,.1)" : "rgba(13,41,48,.08)" }}>
                  <div className="h-full w-1/2 rounded-full" style={{ background: BRAND.pearl }} />
                </div>
                <span className="text-[12px]" style={{ color: i ? "#7A9397" : MUTED }}>Launch / sign-in · {i ? "dark" : "light"}</span>
              </div>
            ))}
          </Panel>
        </div>
      </Section>
    </div>
  );
}

export default BrandIdentity;

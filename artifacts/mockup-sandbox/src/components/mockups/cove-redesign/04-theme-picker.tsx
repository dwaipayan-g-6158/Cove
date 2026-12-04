/* Board 04 — The Themes feature: Settings → Appearance, quick switcher, custom builder. Interactive. */
import { useState } from "react";
import {
  Check, Clock, Contrast, Laptop, Moon, MoonStar, Palette, Sparkles, Sun, Wand2, Image as ImageIcon, Type, Smartphone, Share2,
} from "lucide-react";
import { Sidebar } from "./_shared/home";
import { AppIcon, DIALS, Favicon, THEMES, Thumb, glass, paletteFromTheme, themeById, themeFromSeed, themeVars, useParams, type Mode, type Theme } from "./_shared/design";

const SETTINGS_NAV = [
  { icon: Palette, label: "Appearance", active: true },
  { icon: Type, label: "Layout" },
  { icon: Laptop, label: "Workspaces" },
  { icon: Sparkles, label: "Spotlight & desktop" },
  { icon: Smartphone, label: "This device" },
  { icon: Wand2, label: "AI" },
  { icon: Clock, label: "Focus mode" },
  { icon: Share2, label: "Extension & tokens" },
];

function MiniPreview({ t, mode, active }: { t: Theme; mode: Mode; active: boolean }) {
  const k = t[mode];
  return (
    <div className="relative overflow-hidden" style={{ background: k.bg, borderRadius: 16, height: 128, boxShadow: active ? `0 0 0 2px var(--surface), 0 0 0 4.5px var(--primary)` : "0 0 0 1px var(--line)" }}>
      <div className="absolute inset-0" style={{ background: k.wash }} />
      <div className="relative flex h-full">
        <div className="flex w-[34%] flex-col gap-1.5 p-2.5" style={{ borderRight: `1px solid ${k.line}` }}>
          <div className="mb-1 flex items-center gap-1"><AppIcon size={11} palette={paletteFromTheme(t, mode)} shadow={false} /><span className="h-1.5 w-7 rounded-full" style={{ background: k.text, opacity: 0.8 }} /></div>
          <span className="h-2.5 rounded" style={{ background: k.primarySoft }} />
          {[1, 2, 3, 4].map((i) => <span key={i} className="h-1.5 rounded-full" style={{ background: k.muted, opacity: 0.35, width: `${85 - i * 9}%` }} />)}
        </div>
        <div className="flex-1 p-2.5">
          <div className="h-2.5 w-3/5 rounded-full" style={{ background: k.text, opacity: 0.85 }} />
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-[30px] overflow-hidden" style={{ borderRadius: Math.max(3, t.radius / 4), background: k.surface, border: `1px solid ${k.line}` }}>
                <div className="h-1/2" style={{ background: i === 1 ? k.primary : i === 4 ? k.accent : k.surface2, opacity: i === 1 || i === 4 ? 0.85 : 1 }} />
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-end"><span className="h-3.5 w-10 rounded-full" style={{ background: k.primary }} /></div>
        </div>
      </div>
      {active && <span className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full" style={{ background: "var(--primary)", color: "var(--on-primary)" }}><Check size={12} strokeWidth={3} /></span>}
    </div>
  );
}

function Segmented<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { v: T; label: string; icon: typeof Sun }[] }) {
  return (
    <div className="inline-flex gap-0.5 p-1" style={{ background: "var(--surface2)", borderRadius: 999 }}>
      {items.map(({ v, label, icon: I }) => (
        <button key={v} onClick={() => onChange(v)} className="flex items-center gap-1.5 px-3.5 py-1.5 text-[13px] font-medium" style={{ borderRadius: 999, background: value === v ? "var(--surface)" : "transparent", color: value === v ? "var(--text)" : "var(--muted)", boxShadow: value === v ? "0 1px 3px rgba(0,0,0,.14)" : undefined }}>
          <I size={14} /> {label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button onClick={() => onChange(!on)} className="relative h-[26px] w-[44px] shrink-0 rounded-full transition" style={{ background: on ? "var(--primary)" : "var(--surface2)", boxShadow: "inset 0 0 0 1px var(--line)" }}>
      <span className="absolute top-[3px] h-5 w-5 rounded-full bg-white transition-all" style={{ left: on ? 21 : 3, boxShadow: "0 1px 3px rgba(0,0,0,.3)" }} />
    </button>
  );
}

function Row({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-6 py-4" style={{ borderTop: "1px solid var(--line)" }}>
      <div className="flex-1">
        <div className="text-[14px] font-semibold">{title}</div>
        {sub && <div className="mt-0.5 text-[12.5px]" style={{ color: "var(--muted)" }}>{sub}</div>}
      </div>
      {children}
    </div>
  );
}

const SEEDS = [186, 18, 145, 215, 268, 340, 45, 0];

export function ThemePicker() {
  const p = useParams();
  const [themeId, setThemeId] = useState(p.get("theme") ?? "aurora");
  const [scheme, setScheme] = useState<"light" | "dark" | "auto">((p.get("mode") as "light" | "dark") ?? "dark");
  const [seed, setSeed] = useState(268);
  const [schedule, setSchedule] = useState(true);
  const [matchIcon, setMatchIcon] = useState(true);
  const [perWs, setPerWs] = useState(false);
  const [contrast, setContrast] = useState(true);
  const [wash, setWash] = useState(70);

  const mode: Mode = scheme === "auto" ? "dark" : scheme;
  const theme = themeId === "custom" ? themeFromSeed(seed) : themeById(themeId);
  const k = theme[mode];

  return (
    <div className="relative flex overflow-hidden" style={{ ...themeVars(theme, mode), width: 1440, height: 1080, background: k.bg, transition: "background .5s" }}>
      <div className="pointer-events-none absolute inset-0" style={{ background: k.wash, opacity: wash / 100 + 0.3 }} />
      <div className="relative flex h-full w-full">
        <Sidebar theme={theme} mode={mode} />
        <div className="w-[210px] shrink-0 px-4 pt-9">
          <div className="mb-3 px-3 text-[10.5px] uppercase tracking-[.16em]" style={{ color: "var(--muted)", fontFamily: "'Geist Mono', monospace" }}>Settings</div>
          {SETTINGS_NAV.map(({ icon: I, label, active }) => (
            <div key={label} className="flex items-center gap-2.5 px-3 py-[7px] text-[13px]" style={{ borderRadius: 10, background: active ? "var(--primary-soft)" : undefined, color: active ? "var(--primary)" : "var(--text2)", fontWeight: active ? 600 : 500 }}>
              <I size={15} /> {label}
            </div>
          ))}
        </div>

        <main className="flex-1 overflow-hidden py-9 pr-10">
          <div className="p-8" style={{ ...glass, borderRadius: 28 }}>
            <div className="flex items-start">
              <div>
                <h1 style={{ fontFamily: theme.display, fontSize: theme.display.includes("Serif") ? 40 : 30, fontWeight: theme.display.includes("Serif") ? 400 : 700, letterSpacing: "-0.03em", lineHeight: 1 }}>Appearance</h1>
                <p className="mt-2 text-[13.5px]" style={{ color: "var(--muted)" }}>Pick a theme. Cove re-tints everything — wallpaper, tiles, icon — instantly, across all your devices.</p>
              </div>
              <div className="ml-auto">
                <Segmented<"light" | "dark" | "auto"> value={scheme} onChange={setScheme} items={[{ v: "light", label: "Light", icon: Sun }, { v: "dark", label: "Dark", icon: Moon }, { v: "auto", label: "Auto", icon: Laptop }]} />
              </div>
            </div>

            {/* Theme grid */}
            <div className="mt-7 grid grid-cols-5 gap-4">
              {THEMES.map((t) => (
                <button key={t.id} onClick={() => setThemeId(t.id)} className="text-left">
                  <MiniPreview t={t} mode={mode} active={themeId === t.id} />
                  <div className="mt-2 px-0.5 text-[13px] font-semibold">{t.name}</div>
                  <div className="truncate px-0.5 text-[11.5px]" style={{ color: "var(--muted)" }}>{t.tagline}</div>
                </button>
              ))}
              <button onClick={() => setThemeId("custom")} className="text-left">
                <div className="relative grid h-[128px] place-items-center overflow-hidden" style={{ borderRadius: 16, background: "conic-gradient(from 200deg, #FF6B6B, #FFD93D, #6BCB77, #4D96FF, #9B5DE5, #FF6B6B)", boxShadow: themeId === "custom" ? "0 0 0 2px var(--surface), 0 0 0 4.5px var(--primary)" : "0 0 0 1px var(--line)" }}>
                  <div className="absolute inset-[3px] grid place-items-center" style={{ borderRadius: 13, background: "color-mix(in srgb, var(--surface) 82%, transparent)", backdropFilter: "blur(10px)" }}>
                    <div className="text-center">
                      <Wand2 size={22} className="mx-auto" style={{ color: "var(--primary)" }} />
                      <div className="mt-1.5 text-[12px] font-semibold">From one colour</div>
                    </div>
                  </div>
                </div>
                <div className="mt-2 px-0.5 text-[13px] font-semibold">Custom</div>
                <div className="truncate px-0.5 text-[11.5px]" style={{ color: "var(--muted)" }}>Material-style dynamic colour</div>
              </button>
            </div>

            <div className="mt-7 grid grid-cols-[1fr_340px] gap-8">
              <div>
                {themeId === "custom" && (
                  <Row title="Seed colour" sub="We derive a full tonal palette — surface, ink, accent — from this one hue, tuned for contrast.">
                    <div className="flex items-center gap-2">
                      {SEEDS.map((h) => (
                        <button key={h} onClick={() => setSeed(h)} className="h-7 w-7 rounded-full" style={{ background: `hsl(${h} 62% 50%)`, boxShadow: seed === h ? "0 0 0 2px var(--surface), 0 0 0 4px var(--text)" : undefined }} />
                      ))}
                      <input type="range" min={0} max={359} value={seed} onChange={(e) => setSeed(+e.target.value)} className="ml-2 w-28" style={{ accentColor: `hsl(${seed} 62% 50%)` }} />
                    </div>
                  </Row>
                )}
                <Row title="Schedule dark" sub="Auto follows your OS. Or switch at sunset → sunrise in your timezone (Asia/Kolkata).">
                  <div className="flex items-center gap-3">
                    {schedule && <span className="flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px]" style={{ background: "var(--surface2)", color: "var(--text2)" }}><MoonStar size={13} /> 18:04 → 06:21</span>}
                    <Toggle on={schedule} onChange={setSchedule} />
                  </div>
                </Row>
                <Row title="Wallpaper wash" sub="How much of the theme's ambient colour shows behind your tiles.">
                  <div className="flex items-center gap-3">
                    <ImageIcon size={15} style={{ color: "var(--muted)" }} />
                    <input type="range" min={0} max={100} value={wash} onChange={(e) => setWash(+e.target.value)} className="w-40" style={{ accentColor: k.primary }} />
                    <span className="w-9 text-right font-mono text-[12px]" style={{ color: "var(--muted)" }}>{wash}%</span>
                  </div>
                </Row>
                <Row title="Match app icon to theme" sub="Desktop app, PWA and the browser tab favicon use the theme's icon.">
                  <div className="flex items-center gap-3">
                    <AppIcon size={30} palette={matchIcon ? paletteFromTheme(theme, mode) : undefined} />
                    <Toggle on={matchIcon} onChange={setMatchIcon} />
                  </div>
                </Row>
                <Row title="Different theme per workspace" sub="Work feels like Graphite, Personal feels like Lagoon. Switching workspace switches theme.">
                  <Toggle on={perWs} onChange={setPerWs} />
                </Row>
                <Row title="Respect “Increase contrast”" sub="When your OS asks for more contrast, swap to High Contrast automatically.">
                  <div className="flex items-center gap-3"><Contrast size={16} style={{ color: "var(--muted)" }} /><Toggle on={contrast} onChange={setContrast} /></div>
                </Row>
              </div>

              {/* Live preview card */}
              <div>
                <div className="mb-2 text-[10.5px] uppercase tracking-[.16em]" style={{ color: "var(--muted)", fontFamily: "'Geist Mono', monospace" }}>Live preview</div>
                <div className="p-4" style={{ background: "var(--surface)", border: "1px solid var(--line)", borderRadius: "var(--r)", boxShadow: "var(--shadow)" }}>
                  <div className="aspect-[16/10] overflow-hidden" style={{ borderRadius: "calc(var(--r) * .7)", border: "1px solid var(--line)" }}>
                    <Thumb d={DIALS[2]} dark={mode === "dark"} />
                  </div>
                  <div className="mt-3 flex items-center gap-2"><Favicon d={DIALS[2]} size={16} /><span className="text-[13.5px] font-semibold">{DIALS[2].title}</span></div>
                  <div className="mt-1 pl-6 text-[12px]" style={{ color: "var(--muted)" }}>m3.material.io · saved yesterday</div>
                  <div className="mt-4 flex gap-2">
                    <button className="flex-1 py-2 text-[13px] font-semibold" style={{ background: "var(--primary)", color: "var(--on-primary)", borderRadius: 999 }}>Open</button>
                    <button className="flex-1 py-2 text-[13px] font-semibold" style={{ background: "var(--primary-soft)", color: "var(--primary)", borderRadius: 999 }}>Add to collection</button>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {["design", "color", "reference"].map((tag) => <span key={tag} className="rounded-full px-2.5 py-0.5 text-[11.5px]" style={{ border: "1px solid var(--line)", color: "var(--text2)" }}>#{tag}</span>)}
                    <span className="rounded-full px-2.5 py-0.5 text-[11.5px] font-medium" style={{ background: "color-mix(in srgb, var(--accent) 18%, transparent)", color: "var(--accent)" }}>Healthy</span>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2 rounded-2xl px-3 py-2.5 text-[12px]" style={{ background: "var(--primary-soft)", color: "var(--text2)" }}>
                  <Check size={14} style={{ color: "var(--primary)" }} /> Text contrast {theme.id === "contrast" ? "AAA · 15.8:1" : "AA · 7.2:1"} on this theme
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* Quick switcher popover (from sidebar sun/moon button, or press T) */}
      <div className="absolute bottom-[68px] left-[176px] w-[300px] p-3" style={{ ...glass, background: "color-mix(in srgb, var(--surface) 88%, transparent)", borderRadius: 22, boxShadow: "inset 0 1px 0 var(--glass-edge), 0 30px 60px -20px rgba(0,0,0,.5)" }}>
        <div className="flex items-center justify-between px-1.5 pb-2">
          <span className="text-[12.5px] font-semibold">Quick theme</span>
          <kbd className="rounded-md px-1.5 py-0.5 font-mono text-[10px]" style={{ border: "1px solid var(--line)", color: "var(--muted)" }}>T</kbd>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {THEMES.map((t) => (
            <button key={t.id} onClick={() => setThemeId(t.id)} className="flex flex-col items-center gap-1 rounded-xl py-1.5" style={{ background: themeId === t.id ? "var(--primary-soft)" : undefined }}>
              <span className="relative grid h-10 w-10 place-items-center rounded-full" style={{ background: `linear-gradient(135deg, ${t.light.bg} 0 50%, ${t.dark.bg} 50%)`, boxShadow: themeId === t.id ? "0 0 0 2px var(--primary)" : "inset 0 0 0 1px rgba(0,0,0,.15)" }}>
                <span className="h-4 w-4 rounded-full" style={{ background: `linear-gradient(135deg, ${t.light.primary} 0 50%, ${t.dark.primary} 50%)`, boxShadow: "0 0 0 2px rgba(255,255,255,.85)" }} />
              </span>
              <span className="text-[10.5px] font-medium" style={{ color: themeId === t.id ? "var(--primary)" : "var(--text2)" }}>{t.name === "High Contrast" ? "Contrast" : t.name}</span>
            </button>
          ))}
        </div>
        <div className="mt-2 flex gap-1 p-1" style={{ background: "var(--surface2)", borderRadius: 999 }}>
          {([["light", Sun], ["dark", Moon], ["auto", Laptop]] as const).map(([v, I]) => (
            <button key={v} onClick={() => setScheme(v)} className="grid flex-1 place-items-center py-1.5" style={{ borderRadius: 999, background: scheme === v ? "var(--surface)" : undefined, color: scheme === v ? "var(--text)" : "var(--muted)" }}><I size={14} /></button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default ThemePicker;

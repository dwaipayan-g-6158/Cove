/* Board 02 — The eight launch themes, each shown in light + dark on the redesigned Home. */
import { HomeScreen, Scaled } from "./_shared/home";
import { AppIcon, THEMES, paletteFromTheme } from "./_shared/design";

const INK = "#0D2930";
const MUTED = "#6A8287";

export function ThemeGallery() {
  return (
    <div className="min-h-screen w-[1600px] px-20 pb-24 pt-16" style={{ background: "#F4F6F5", fontFamily: "'Geist', system-ui, sans-serif", color: INK }}>
      <div className="font-mono text-[12px] uppercase tracking-[.18em]" style={{ color: MUTED }}>Cove 2.0 · Themes · Board 02 of 05</div>
      <div className="mt-4 flex items-end gap-10">
        <h1 className="text-[68px] font-semibold leading-[.95] tracking-[-0.055em]">
          Eight themes.<br /><span style={{ fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontWeight: 400, color: "#126E76" }}>Every one</span> light &amp; dark.
        </h1>
        <p className="mb-2 max-w-[560px] text-[16px] leading-relaxed" style={{ color: MUTED }}>
          A theme is more than an accent: it sets surface, ink, wash, accent, radius and display type together — so
          every combination is designed, not generated. Plus a Material-style <b style={{ color: INK }}>Custom</b> theme built from one seed colour.
        </p>
      </div>

      <div className="mt-14 grid grid-cols-2 gap-x-8 gap-y-14">
        {THEMES.map((t) => (
          <div key={t.id}>
            <div className="mb-4 flex items-center gap-3">
              <AppIcon size={36} palette={paletteFromTheme(t)} />
              <div>
                <div className="text-[20px] font-semibold tracking-[-0.02em]">{t.name}</div>
                <div className="text-[13.5px]" style={{ color: MUTED }}>{t.tagline}</div>
              </div>
              <div className="ml-auto flex gap-1.5">
                {[t.light.bg, t.light.surface2, t.light.primary, t.light.accent, t.dark.bg, t.dark.primary].map((c, i) => (
                  <span key={i} className="h-6 w-6 rounded-full" style={{ background: c, boxShadow: "inset 0 0 0 1px rgba(0,0,0,.08)" }} />
                ))}
              </div>
            </div>
            <div className="relative h-[360px]">
              <div className="absolute left-0 top-0 overflow-hidden rounded-[18px]" style={{ boxShadow: "0 24px 50px -24px rgba(13,41,48,.35)", border: "1px solid rgba(0,0,0,.06)" }}>
                <Scaled scale={0.37}><HomeScreen theme={t} mode="light" showThemeChip={false} /></Scaled>
              </div>
              <div className="absolute bottom-0 right-0 overflow-hidden rounded-[18px]" style={{ boxShadow: "0 30px 60px -24px rgba(0,0,0,.55)", border: "1px solid rgba(255,255,255,.06)" }}>
                <Scaled scale={0.3}><HomeScreen theme={t} mode="dark" showThemeChip={false} /></Scaled>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2 text-[12px]" style={{ color: MUTED }}>
              <span className="rounded-full px-2.5 py-1" style={{ background: "#fff", border: "1px solid rgba(0,0,0,.06)" }}>Radius {t.radius}px</span>
              <span className="rounded-full px-2.5 py-1" style={{ background: "#fff", border: "1px solid rgba(0,0,0,.06)" }}>Display · {t.display.split(",")[0].replace(/'/g, "")}</span>
              {t.id === "contrast" && <span className="rounded-full px-2.5 py-1 font-semibold" style={{ background: "#0037A8", color: "#fff" }}>Auto-selected when OS “Increase contrast” is on</span>}
              {t.id === "bloom" && <span className="rounded-full px-2.5 py-1" style={{ background: "#EADDFF", color: "#381E72" }}>Material 3 tonal palette</span>}
              {t.id === "graphite" && <span className="rounded-full px-2.5 py-1" style={{ background: "#1D1D1F", color: "#fff" }}>No wallpaper wash</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default ThemeGallery;

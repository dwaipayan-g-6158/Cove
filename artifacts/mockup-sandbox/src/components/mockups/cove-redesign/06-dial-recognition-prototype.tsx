/**
 * PROTOTYPE — throwaway. Question: "How should a dial thumbnail look so a
 * bookmark is recognisable at a glance, and how should hover reveal the favicon?"
 * Five structurally different variants, switchable via ?variant=A..E and the
 * floating bar (or ← / → keys). No persistence, fake screenshots, real favicons.
 */
import { useEffect, useState, type CSSProperties } from "react";

type Site = { title: string; domain: string; brand: string };

const SITES: Site[] = [
  { title: "GitHub", domain: "github.com", brand: "#24292f" },
  { title: "YouTube", domain: "youtube.com", brand: "#ff0000" },
  { title: "Figma", domain: "figma.com", brand: "#a259ff" },
  { title: "Notion", domain: "notion.so", brand: "#111111" },
  { title: "Stack Overflow", domain: "stackoverflow.com", brand: "#f48024" },
  { title: "Zoho Mail", domain: "mail.zoho.com", brand: "#e42527" },
  { title: "Spotify", domain: "spotify.com", brand: "#1db954" },
  { title: "Linear", domain: "linear.app", brand: "#5e6ad2" },
  { title: "Wikipedia", domain: "wikipedia.org", brand: "#636466" },
  { title: "Reddit", domain: "reddit.com", brand: "#ff4500" },
  { title: "MDN Docs", domain: "developer.mozilla.org", brand: "#1b1b1b" },
  { title: "Vercel", domain: "vercel.com", brand: "#000000" },
];

const fav = (d: string, sz = 128) =>
  `https://www.google.com/s2/favicons?domain=${d}&sz=${sz}`;

/** Fake "page screenshot" — deliberately generic, like most real screenshots. */
function FakeShot({ site, style }: { site: Site; style?: CSSProperties }) {
  return (
    <div className="absolute inset-0 bg-white p-2 flex flex-col gap-1.5" style={style}>
      <div className="h-3 rounded-sm" style={{ background: site.brand, opacity: 0.85 }} />
      <div className="flex gap-1.5 flex-1">
        <div className="w-1/4 rounded-sm bg-gray-100" />
        <div className="flex-1 flex flex-col gap-1">
          <div className="h-2 w-3/4 rounded bg-gray-200" />
          <div className="h-2 w-1/2 rounded bg-gray-200" />
          <div className="flex-1 rounded-sm bg-gray-100" />
          <div className="h-2 w-2/3 rounded bg-gray-200" />
        </div>
      </div>
    </div>
  );
}

const Label = ({ site }: { site: Site }) => (
  <div className="mt-2 text-xs text-gray-300 truncate text-center">{site.title}</div>
);

/* A — Hover reveal: screenshot, hover blurs it and pops the logo in the centre */
function VariantA() {
  return (
    <Grid>
      {SITES.map((s) => (
        <div key={s.domain} className="group">
          <div className="relative aspect-[16/10] rounded-xl overflow-hidden ring-1 ring-white/10">
            <FakeShot site={s} />
            <div className="absolute inset-0 flex items-center justify-center bg-black/0 backdrop-blur-0 transition-all duration-300 group-hover:bg-black/40 group-hover:backdrop-blur-md">
              <img
                src={fav(s.domain)}
                className="w-14 h-14 rounded-2xl bg-white p-2 shadow-xl scale-50 opacity-0 transition-all duration-300 group-hover:scale-100 group-hover:opacity-100"
              />
            </div>
          </div>
          <Label site={s} />
        </div>
      ))}
    </Grid>
  );
}

/* B — Always-on badge: small favicon pinned in the corner; hover grows it into a brand cover */
function VariantB() {
  return (
    <Grid>
      {SITES.map((s) => (
        <div key={s.domain} className="group">
          <div className="relative aspect-[16/10] rounded-xl overflow-hidden ring-1 ring-white/10">
            <FakeShot site={s} />
            <div
              className="absolute left-2 bottom-2 w-8 h-8 rounded-lg flex items-center justify-center shadow-lg transition-all duration-300 ease-out group-hover:left-0 group-hover:bottom-0 group-hover:w-full group-hover:h-full group-hover:rounded-none"
              style={{ background: s.brand }}
            >
              <img src={fav(s.domain)} className="w-5 h-5 transition-all duration-300 group-hover:w-12 group-hover:h-12 rounded" />
            </div>
          </div>
          <Label site={s} />
        </div>
      ))}
    </Grid>
  );
}

/* C — Brand tile first: big logo on the site's colour; screenshot only on hover (inverted) */
function VariantC() {
  return (
    <Grid>
      {SITES.map((s) => (
        <div key={s.domain} className="group">
          <div className="relative aspect-[16/10] rounded-xl overflow-hidden" style={{ background: `linear-gradient(135deg, ${s.brand}, ${s.brand}cc)` }}>
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 transition-opacity duration-300 group-hover:opacity-0">
              <img src={fav(s.domain)} className="w-12 h-12 rounded-xl bg-white/95 p-1.5 shadow" />
              <span className="text-[10px] font-medium text-white/80">{s.domain}</span>
            </div>
            <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300">
              <FakeShot site={s} />
            </div>
          </div>
          <Label site={s} />
        </div>
      ))}
    </Grid>
  );
}

/* D — Flip card: front = brand band + logo + name, back = screenshot preview */
function VariantD() {
  return (
    <Grid>
      {SITES.map((s) => (
        <div key={s.domain} className="group [perspective:800px]">
          <div className="relative aspect-[16/10] transition-transform duration-500 [transform-style:preserve-3d] group-hover:[transform:rotateY(180deg)]">
            <div className="absolute inset-0 rounded-xl overflow-hidden bg-[#1c1c22] ring-1 ring-white/10 [backface-visibility:hidden] flex">
              <div className="w-2" style={{ background: s.brand }} />
              <div className="flex-1 flex items-center gap-3 px-3">
                <img src={fav(s.domain)} className="w-10 h-10 rounded-lg" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{s.title}</div>
                  <div className="text-[10px] text-gray-400 truncate">{s.domain}</div>
                </div>
              </div>
            </div>
            <div className="absolute inset-0 rounded-xl overflow-hidden [backface-visibility:hidden] [transform:rotateY(180deg)]">
              <FakeShot site={s} />
            </div>
          </div>
        </div>
      ))}
    </Grid>
  );
}

/* E — Spotlight: logo + colour glow always on; hovering one dims the rest and shows a large preview */
function VariantE() {
  const [hover, setHover] = useState<string | null>(null);
  const hovered = SITES.find((s) => s.domain === hover);
  return (
    <div className="flex gap-8">
      <div className="grid grid-cols-4 gap-4 flex-1">
        {SITES.map((s) => (
          <button
            key={s.domain}
            onMouseEnter={() => setHover(s.domain)}
            onMouseLeave={() => setHover(null)}
            className="relative aspect-square rounded-2xl flex flex-col items-center justify-center gap-2 transition-all duration-200"
            style={{
              background: `radial-gradient(circle at 50% 40%, ${s.brand}55, #18181d 70%)`,
              opacity: hover && hover !== s.domain ? 0.35 : 1,
              transform: hover === s.domain ? "scale(1.06)" : "none",
              boxShadow: hover === s.domain ? `0 0 0 2px ${s.brand}, 0 10px 40px ${s.brand}66` : "none",
            }}
          >
            <img src={fav(s.domain)} className="w-12 h-12 rounded-xl" />
            <span className="text-xs text-gray-200">{s.title}</span>
          </button>
        ))}
      </div>
      <div className="w-80 shrink-0">
        <div className="relative aspect-[16/10] rounded-xl overflow-hidden ring-1 ring-white/10 bg-[#18181d]">
          {hovered ? <FakeShot site={hovered} /> : <div className="absolute inset-0 flex items-center justify-center text-xs text-gray-500">Hover a dial to preview</div>}
        </div>
        {hovered && <div className="mt-2 text-sm text-gray-300">{hovered.title} · <span className="text-gray-500">{hovered.domain}</span></div>}
      </div>
    </div>
  );
}

const Grid = ({ children }: { children: React.ReactNode }) => (
  <div className="grid grid-cols-4 gap-5">{children}</div>
);

const VARIANTS = [
  { key: "A", name: "Hover reveal (blur + logo pop)", C: VariantA, note: "Screenshot stays primary. Logo only appears on hover — at-a-glance recognition still depends on the screenshot." },
  { key: "B", name: "Corner badge → brand cover", C: VariantB, note: "Favicon always visible in the corner, so you can scan without hovering. Hover expands it to fill the tile." },
  { key: "C", name: "Brand tile first (inverted)", C: VariantC, note: "Logo on the site's own colour is the default; screenshot is the hover detail. Strongest glance recognition." },
  { key: "D", name: "Flip card (identity / preview)", C: VariantD, note: "Front is a compact identity card (colour stripe, logo, name). Hover flips to the page preview." },
  { key: "E", name: "Spotlight + side preview", C: VariantE, note: "Glowing logo tiles; hover dims everything else and shows a large preview panel. Good for big grids." },
];

function Switcher({ idx, set }: { idx: number; set: (i: number) => void }) {
  const v = VARIANTS[idx];
  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-full bg-yellow-300 text-black px-3 py-1.5 shadow-2xl font-mono text-sm">
      <button onClick={() => set((idx - 1 + VARIANTS.length) % VARIANTS.length)}>←</button>
      <span>{v.key} ({v.name})</span>
      <button onClick={() => set((idx + 1) % VARIANTS.length)}>→</button>
    </div>
  );
}

export default function DialRecognitionPrototype() {
  const initial = Math.max(0, VARIANTS.findIndex((v) => v.key === new URLSearchParams(location.search).get("variant")));
  const [idx, setIdx] = useState(initial);
  const set = (i: number) => {
    setIdx(i);
    const u = new URL(location.href);
    u.searchParams.set("variant", VARIANTS[i].key);
    history.replaceState(null, "", u);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input,textarea,[contenteditable]")) return;
      if (e.key === "ArrowRight") set((idx + 1) % VARIANTS.length);
      if (e.key === "ArrowLeft") set((idx - 1 + VARIANTS.length) % VARIANTS.length);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const V = VARIANTS[idx];
  return (
    <div className="min-h-screen bg-[#0f0f13] text-white p-10 pb-24">
      <div className="text-[10px] uppercase tracking-widest text-yellow-300 mb-1">Prototype · throwaway</div>
      <h1 className="text-xl font-semibold">{V.key}. {V.name}</h1>
      <p className="text-sm text-gray-400 mb-8 max-w-2xl">{V.note}</p>
      <V.C />
      <Switcher idx={idx} set={set} />
    </div>
  );
}

import { Children, cloneElement, isValidElement, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAccount, useSignOut } from "@/lib/auth";
import {
  useUpdateSettings, getGetSettingsQueryKey, useSetAiKey, useDeleteAiKey, useTestAiKey, useListFocusCategories, useGetFocusBlocklist,
  getGetFocusBlocklistQueryKey, useListApiTokens, getListApiTokensQueryKey, useCreateApiToken, useRevokeApiToken,
  useListGroups, useUpdateWorkspace, useDeleteWorkspace, getListWorkspacesQueryKey,
  type Settings, type SettingsUpdate, type Workspace, type WorkspaceList, type WorkspaceUpdate,
  useGetSearchStatus, getGetSearchStatusQueryKey, useReindexSearch, useGetMe, clearSearchHistory, type SearchStatus,
  useRefreshDialLayouts, useRetakeDialPictures,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Confirm, CoveMark, DIAL_STYLES, JobProgress, PageHeader, RowSkeletons, isJobActive, useJobPoll, type DialStyle } from "@/components/common";
import { MODES, ThemeSwatch } from "@/components/theme-switcher";
import { useAppearance, loadFont } from "@/lib/appearance";
import { BRAND_ICON, THEMES, contrastRatio, getTheme, mix, themeFromSeed, type Mode, type Theme, type ThemeId } from "@/lib/themes";
import { ACCENTS, BASE, BG_PRESETS, FONTS, ago, copyText, errMessage, useHiddenGroups } from "@/lib/cove";
import { useHiddenSites } from "@/lib/use-hidden-sites";
import {
  isDesktop, setSpotlightShortcut, getSpotlightShortcut, pauseSpotlightShortcut, prettyShortcut, shortcutFromEvent,
  findTrayApp, connectTrayApp, disconnectTrayApp, type TrayApp,
} from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { EXTENSION_DOWNLOAD_URL } from "@/lib/links";
import { tokenPrefixLabel } from "@/lib/wording";
import { WORKSPACE_ICONS, useWorkspaces } from "@/lib/workspaces";
import { NewWorkspaceDialog } from "@/components/workspace-switcher";

const SECTIONS = [
  ["appearance", "Appearance", "lucide:palette"], ["layout", "Layout", "lucide:layout-grid"], ["workspaces", "Workspaces", "lucide:layers-2"], ["spotlight", "Spotlight & desktop", "lucide:command"], ["search", "Search", "lucide:search"],
  ["device", "This device", "lucide:monitor-smartphone"], ["ai", "AI", "lucide:sparkles"], ["focus", "Focus mode", "lucide:target"],
  ["tokens", "Extension & tokens", "lucide:puzzle"], ["account", "Account", "lucide:user-round"],
] as const;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function Section({ id, title, sub, children }: { id: string; title: string; sub?: string; children: ReactNode }) {
  return (
    <section id={id} className="glass scroll-mt-8 rounded-3xl p-6 md:p-8">
      <h2 className="font-display text-xl font-semibold">{title}</h2>
      {sub && <p className="mt-1 text-sm text-muted-foreground">{sub}</p>}
      <div className="mt-6 space-y-6">{children}</div>
    </section>
  );
}
function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  // Give a lone control (switch, slider, select trigger) the row's visible label as its accessible name.
  children = Children.map(children, (c) =>
    isValidElement<{ "aria-label"?: string; children?: ReactNode }>(c) && typeof c.type !== "string" && !c.props["aria-label"] && typeof c.props.children !== "string" ? cloneElement(c, { "aria-label": label }) : c,
  );
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div><div className="text-sm font-medium">{label}</div>{hint && <div className="text-xs text-muted-foreground">{hint}</div>}</div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
/** The ::after copy is invisible and bold: every option reserves its bold width, so choosing one never resizes the control. */
function Seg<T extends string>({ value, options, onChange, testid }: { value: T; options: [T, string][]; onChange: (v: T) => void; testid: string }) {
  return (
    <div className="inline-flex max-w-full flex-wrap rounded-xl bg-muted/70 p-1">
      {options.map(([v, l]) => <button key={v} onClick={() => onChange(v)} data-label={l} className={cn("flex flex-col items-center rounded-lg px-3 py-1.5 text-sm transition after:invisible after:block after:h-0 after:overflow-hidden after:font-medium after:content-[attr(data-label)]", value === v ? "bg-card font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")} data-testid={`${testid}-${v}`}>{l}</button>)}
    </div>
  );
}

/** Miniature of the Cove layout drawn in a theme's colours. */
function ThemePreview({ t, mode, active }: { t: Theme; mode: Mode; active: boolean }) {
  const k = t[mode];
  const line = mix(k.bg, k.text, t.id === "contrast" ? 0.6 : 0.12);
  return (
    <div className={cn("relative h-[112px] overflow-hidden rounded-2xl transition", active ? "ring-2 ring-primary ring-offset-2 ring-offset-card" : "ring-1 ring-border")} style={{ background: k.bg }}>
      <div className="absolute inset-0" style={{ background: k.wash }} />
      <div className="relative flex h-full">
        <div className="flex w-[34%] flex-col gap-1.5 p-2.5" style={{ borderRight: `1px solid ${line}` }}>
          <div className="mb-1 flex items-center gap-1"><CoveMark size={11} palette={t.icon} /><span className="h-1.5 w-7 rounded-full" style={{ background: k.text, opacity: 0.8 }} /></div>
          <span className="h-2.5 rounded" style={{ background: k.primary, opacity: 0.18 }} />
          {[1, 2, 3, 4].map((i) => <span key={i} className="h-1.5 rounded-full" style={{ background: k.muted, opacity: 0.35, width: `${85 - i * 9}%` }} />)}
        </div>
        <div className="flex-1 p-2.5">
          <div className="h-2.5 w-3/5 rounded-full" style={{ background: k.text, opacity: 0.85 }} />
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-[26px] overflow-hidden" style={{ borderRadius: Math.max(3, t.radius / 4), background: k.surface, border: `1px solid ${line}` }}>
                <div className="h-1/2" style={{ background: i === 1 ? k.primary : i === 4 ? k.accent : k.surface2, opacity: i === 1 || i === 4 ? 0.85 : 1 }} />
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-end"><span className="h-3 w-9 rounded-full" style={{ background: k.primary }} /></div>
        </div>
      </div>
      {active && <span className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full bg-primary text-primary-foreground"><Icon icon="lucide:check" className="h-3 w-3" /></span>}
    </div>
  );
}

const SEEDS = [186, 18, 145, 215, 268, 340, 45, 0];

function ThemesPanel({ s, save }: { s: Settings; save: (p: SettingsUpdate) => void }) {
  const { mode, theme, overrideReason } = useAppearance();
  const [seed, setSeed] = useState(s.themeSeed);
  useEffect(() => setSeed(s.themeSeed), [s.themeSeed]);
  const all = [...THEMES, themeFromSeed(seed)];
  const ratio = contrastRatio(theme[mode].text, theme[mode].bg);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm font-medium">Theme</div>
        <div className="inline-flex gap-0.5 rounded-full bg-muted p-1" role="radiogroup" aria-label="Light or dark">
          {MODES.map(([v, label, icon]) => (
            <button key={v} role="radio" aria-checked={s.themeMode === v} onClick={() => save({ themeMode: v })} className={cn("flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition", s.themeMode === v ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")} data-testid={`seg-theme-${v}`}>
              <Icon icon={icon} className="h-3.5 w-3.5" />{label}
            </button>
          ))}
        </div>
      </div>
      {overrideReason && (
        <p className="rounded-xl bg-primary/10 px-3 py-2 text-xs text-muted-foreground">
          {overrideReason === "contrast" ? "You're seeing High Contrast because your system asks for more contrast. Turn off “Respect Increase contrast” below to use your pick." : "The active workspace has its own theme. Change it under Workspaces."}
        </p>
      )}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {all.map((t) => (
          <button key={t.id} onClick={() => save({ themeId: t.id })} className="text-left" aria-pressed={s.themeId === t.id} data-testid={`theme-${t.id}`}>
            {t.id === "custom" ? (
              <div className={cn("relative grid h-[112px] place-items-center overflow-hidden rounded-2xl", s.themeId === "custom" ? "ring-2 ring-primary ring-offset-2 ring-offset-card" : "ring-1 ring-border")} style={{ background: "conic-gradient(from 200deg, #FF6B6B, #FFD93D, #6BCB77, #4D96FF, #9B5DE5, #FF6B6B)" }}>
                <div className="absolute inset-[3px] grid place-items-center rounded-[13px] bg-card/85 backdrop-blur">
                  <div className="text-center"><Icon icon="lucide:wand-2" className="mx-auto h-5 w-5 text-primary" /><div className="mt-1.5 text-xs font-semibold">From one colour</div></div>
                </div>
              </div>
            ) : (
              <ThemePreview t={t} mode={mode} active={s.themeId === t.id} />
            )}
            <div className="mt-2 px-0.5 text-[13px] font-semibold">{t.name}</div>
            <div className="truncate px-0.5 text-[11.5px] text-muted-foreground">{t.id === "custom" ? "Material-style dynamic colour" : t.tagline}</div>
          </button>
        ))}
      </div>
      {s.themeId === "custom" && (
        <Row label="Seed colour" hint="Cove builds a full palette (surfaces, ink, accent) from this one hue.">
          <div className="flex flex-wrap items-center gap-2">
            {SEEDS.map((h) => <button key={h} onClick={() => { setSeed(h); save({ themeSeed: h }); }} aria-label={`Hue ${h}`} className={cn("h-7 w-7 rounded-full ring-offset-2 ring-offset-card", seed === h && "ring-2 ring-foreground")} style={{ background: `hsl(${h} 62% 50%)` }} />)}
            <Slider className="ml-2 w-32" min={0} max={359} step={1} value={[seed]} onValueChange={([v]) => setSeed(v!)} onValueCommit={([v]) => save({ themeSeed: v })} data-testid="slider-theme-seed" />
          </div>
        </Row>
      )}
      <div className="divide-y rounded-2xl border bg-card/40 px-4">
        <div className="py-4">
          <Row label="Schedule dark" hint={s.themeMode === "auto" ? "In Auto, go dark at set times instead of following your system." : "Choose Auto above to use a schedule."}>
            <Switch checked={s.themeSchedule} disabled={s.themeMode !== "auto"} onCheckedChange={(v) => save({ themeSchedule: v })} data-testid="switch-theme-schedule" />
          </Row>
          {s.themeSchedule && s.themeMode === "auto" && (
            <div className="mt-3 flex items-center gap-2 text-sm">
              <Icon icon="lucide:moon-star" className="h-4 w-4 text-muted-foreground" />
              <Input type="time" className="w-32" defaultValue={s.darkStart} onBlur={(e) => e.target.value && e.target.value !== s.darkStart && save({ darkStart: e.target.value })} data-testid="input-dark-start" />
              <span className="text-muted-foreground">to</span>
              <Input type="time" className="w-32" defaultValue={s.darkEnd} onBlur={(e) => e.target.value && e.target.value !== s.darkEnd && save({ darkEnd: e.target.value })} data-testid="input-dark-end" />
            </div>
          )}
        </div>
        <div className="py-4">
          <Row label="Match app icon to theme" hint="The browser tab icon and the logo in Cove use the theme's colours.">
            <div className="flex items-center gap-3"><CoveMark size={28} palette={s.matchIcon ? theme.icon : BRAND_ICON} /><Switch checked={s.matchIcon} onCheckedChange={(v) => save({ matchIcon: v })} aria-label="Match app icon to theme" data-testid="switch-match-icon" /></div>
          </Row>
        </div>
        <div className="py-4">
          <Row label="Respect “Increase contrast”" hint="When your system asks for more contrast, switch to High Contrast automatically.">
            <Switch checked={s.autoContrast} onCheckedChange={(v) => save({ autoContrast: v })} data-testid="switch-auto-contrast" />
          </Row>
        </div>
      </div>
      <p className="flex items-center gap-2 text-xs text-muted-foreground" data-testid="text-contrast">
        <Icon icon="lucide:check" className="h-3.5 w-3.5 text-primary" />
        Text contrast {ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : "low"} · {ratio.toFixed(1)}:1 on {theme.name}, {mode}
      </p>
    </div>
  );
}

/** Per-workspace theme: "Main theme" or any of the eight. */
function WorkspaceThemePicker({ value, onChange }: { value: string | null; onChange: (v: ThemeId | null) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button onClick={() => onChange(null)} className={cn("rounded-full border px-3 py-1.5 text-xs font-medium transition", !value && "border-primary bg-primary/10 text-primary")}>Main theme</button>
      {THEMES.map((t) => (
        <button key={t.id} onClick={() => onChange(t.id)} title={t.name} aria-label={t.name} aria-pressed={value === t.id}>
          <ThemeSwatch t={getTheme(t.id)} size={28} active={value === t.id} />
        </button>
      ))}
    </div>
  );
}

function BgPicker({ value, onChange, dark }: { value: string | null; onChange: (v: string | null) => void; dark: boolean }) {
  const [custom, setCustom] = useState(value && !value.startsWith("preset:") ? value : "");
  const presets = BG_PRESETS.filter((p) => (dark ? ["preset:dusk", "preset:abyss", "preset:bioluminescence"] : ["preset:dawn", "preset:lagoon", "preset:tidepool", "preset:shell", "preset:fog"]).includes(p.id));
  const others = BG_PRESETS.filter((p) => !presets.includes(p));
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        <button onClick={() => onChange(null)} className={cn("flex aspect-[4/3] items-center justify-center rounded-xl border text-xs text-muted-foreground", !value && "ring-2 ring-primary")} data-testid={`bg-${dark ? "dark" : "light"}-none`}>Plain</button>
        {[...presets, ...others].map((p) => (
          <button key={p.id} onClick={() => onChange(p.id)} className={cn("group relative aspect-[4/3] overflow-hidden rounded-xl ring-offset-2 ring-offset-card transition hover:scale-[1.03]", value === p.id && "ring-2 ring-primary")} style={{ background: p.css }} data-testid={`bg-${dark ? "dark" : "light"}-${p.id}`}>
            <span className="absolute bottom-1 left-1.5 rounded bg-black/30 px-1 text-[10px] text-white backdrop-blur">{p.label}</span>
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <Input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Or paste an image URL" className="text-xs" data-testid={`input-bg-${dark ? "dark" : "light"}-url`} />
        <Button variant="outline" onClick={() => custom.trim() && onChange(custom.trim())} disabled={!custom.trim()} data-testid={`button-bg-${dark ? "dark" : "light"}-url`}>Use</Button>
      </div>
    </div>
  );
}

function WorkspaceCard({ w, canDelete, isActive }: { w: Workspace; canDelete: boolean; isActive: boolean }) {
  const qc = useQueryClient();
  const update = useUpdateWorkspace();
  const del = useDeleteWorkspace();
  const [name, setName] = useState(w.name);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setName(w.name), [w.name]);
  const apply = (list: WorkspaceList) => qc.setQueryData(getListWorkspacesQueryKey(), list);
  const save = (data: WorkspaceUpdate, msg?: string) => update.mutate({ id: w.id, data }, {
    onSuccess: (list) => { apply(list); if (msg) toast.success(msg); },
    onError: (e) => toast.error(errMessage(e)),
  });
  const scheduled = !!(w.autoStart && w.autoEnd);
  return (
    <div className="rounded-2xl border bg-card/50" data-testid={`workspace-card-${w.id}`}>
      <button className="flex w-full items-center gap-3 p-3 text-left" onClick={() => setOpen(!open)}>
        <span className="flex h-8 w-8 items-center justify-center rounded-lg text-white" style={{ background: w.color ?? "hsl(var(--primary))" }}><Icon icon={w.icon ?? "lucide:house"} className="h-4 w-4" /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{w.name}{isActive && <span className="ml-2 text-xs font-normal text-primary">Active</span>}</span>
          <span className="block text-xs text-muted-foreground">{w.groupCount} group{w.groupCount === 1 ? "" : "s"}{scheduled ? ` · auto ${w.autoStart}–${w.autoEnd}` : ""}</span>
        </span>
        <Icon icon="lucide:chevron-down" className={cn("h-4 w-4 text-muted-foreground transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-5 border-t p-4">
          <div className="flex gap-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} data-testid={`input-workspace-rename-${w.id}`} />
            <Button variant="outline" disabled={!name.trim() || name.trim() === w.name} onClick={() => save({ name: name.trim() }, "Renamed")}>Rename</Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {WORKSPACE_ICONS.map((i) => (
              <button key={i} onClick={() => save({ icon: i })} aria-label={i.split(":")[1]} className={cn("flex h-8 w-8 items-center justify-center rounded-lg border transition hover:border-primary/50", w.icon === i && "border-primary bg-primary/10 text-primary")}><Icon icon={i} className="h-4 w-4" /></button>
            ))}
            <span className="mx-1 w-px bg-border" />
            {ACCENTS.map((a) => <button key={a.id} onClick={() => save({ color: a.hex })} title={a.label} aria-label={a.label} className={cn("h-8 w-8 rounded-full ring-offset-2 ring-offset-card", w.color === a.hex && "ring-2 ring-foreground/60")} style={{ background: a.hex }} />)}
          </div>
          <div className="space-y-2">
            <div className="text-sm font-medium">Theme <span className="font-normal text-muted-foreground">(switching to this workspace switches the look)</span></div>
            <WorkspaceThemePicker value={w.themeId} onChange={(v) => save({ themeId: v })} />
          </div>
          <div className="space-y-2">
            <div className="text-sm font-medium">Wallpaper <span className="font-normal text-muted-foreground">(light theme; leave Plain to use your main wallpaper)</span></div>
            <BgPicker value={w.backgroundLight} onChange={(v) => save({ backgroundLight: v })} dark={false} />
          </div>
          <div className="space-y-2">
            <div className="text-sm font-medium">Wallpaper <span className="font-normal text-muted-foreground">(dark theme)</span></div>
            <BgPicker value={w.backgroundDark} onChange={(v) => save({ backgroundDark: v })} dark />
          </div>
          <div className="space-y-3">
            <Row label="Switch automatically" hint="Cove opens this workspace during these hours. Switching by hand still works.">
              <Switch checked={scheduled} onCheckedChange={(v) => save(v ? { autoStart: "09:00", autoEnd: "18:00", autoDays: [1, 2, 3, 4, 5] } : { autoStart: null, autoEnd: null })} data-testid={`switch-workspace-auto-${w.id}`} />
            </Row>
            {scheduled && (
              <div className="flex flex-wrap items-center gap-2">
                <Input type="time" className="w-32" defaultValue={w.autoStart!} onBlur={(e) => e.target.value && e.target.value !== w.autoStart && save({ autoStart: e.target.value })} data-testid={`input-workspace-start-${w.id}`} />
                <span className="text-sm text-muted-foreground">to</span>
                <Input type="time" className="w-32" defaultValue={w.autoEnd!} onBlur={(e) => e.target.value && e.target.value !== w.autoEnd && save({ autoEnd: e.target.value })} data-testid={`input-workspace-end-${w.id}`} />
                <div className="flex gap-1">
                  {DAYS.map((d, i) => (
                    <button key={d} onClick={() => save({ autoDays: w.autoDays.includes(i) ? w.autoDays.filter((x) => x !== i) : [...w.autoDays, i].sort() })} className={cn("rounded-lg px-2 py-1 text-xs transition", w.autoDays.includes(i) ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{d}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
          {canDelete && (
            <div className="flex justify-end">
              <Button variant="ghost" className="text-destructive" onClick={() => setConfirm(true)} data-testid={`button-workspace-delete-${w.id}`}><Icon icon="lucide:trash-2" />Delete workspace</Button>
            </div>
          )}
        </div>
      )}
      <Confirm
        open={confirm}
        onOpenChange={setConfirm}
        title={`Delete ${w.name}?`}
        body="Its groups and links are kept: they move to your next workspace."
        onConfirm={() => del.mutate({ id: w.id }, {
          onSuccess: (list) => { apply(list); void qc.invalidateQueries(); toast.success("Workspace deleted"); },
          onError: (e) => toast.error(errMessage(e)),
        })}
      />
    </div>
  );
}

function WorkspacesSection() {
  const { items, isLoading, active } = useWorkspaces();
  const [creating, setCreating] = useState(false);
  return (
    <Section id="workspaces" title="Workspaces" sub="Separate sets of groups, each with its own wallpaper. Your Library, collections and search cover all of them.">
      {isLoading ? <RowSkeletons n={2} /> : (
        <div className="space-y-2">{items.map((w) => <WorkspaceCard key={w.id} w={w} canDelete={items.length > 1} isActive={w.id === active?.id} />)}</div>
      )}
      <Button variant="outline" onClick={() => setCreating(true)} disabled={items.length >= 12} data-testid="button-settings-new-workspace"><Icon icon="lucide:plus" />New workspace</Button>
      <NewWorkspaceDialog open={creating} onOpenChange={setCreating} />
    </Section>
  );
}

function AiSection({ s }: { s: Settings }) {
  const qc = useQueryClient();
  const [key, setKey] = useState("");
  const [model, setModel] = useState(s.ai.chatModel ?? "");
  const setK = useSetAiKey();
  const delK = useDeleteAiKey();
  const test = useTestAiKey();
  const patchAi = (ai: Settings["ai"]) => qc.setQueryData(getGetSettingsQueryKey(), (o: Settings | undefined) => (o ? { ...o, ai } : o));
  return (
    <Section id="ai" title="AI" sub="The assistant uses your own key. Cove never shares your library with anyone else.">
      <div className="rounded-2xl bg-muted/50 p-4 text-sm">
        <div className="flex items-center gap-2 font-medium"><Icon icon="lucide:tags" className="h-4 w-4 text-primary" />Auto-tagging</div>
        <p className="mt-1 text-muted-foreground">New links get tags, a category and a kind pill from smart rules (sites, paths and page metadata). It works offline and costs nothing.</p>
      </div>
      {s.ai.builtInAvailable && !s.ai.hasChatKey ? (
        <div className="flex items-center gap-2 rounded-2xl border p-4 text-sm" data-testid="ai-builtin">
          <Icon icon="lucide:sparkles" className="h-5 w-5 text-primary" />
          <div><div className="font-medium">Built-in AI is on</div><div className="text-muted-foreground">The assistant uses Zoho Catalyst QuickML (GLM-4.7 Flash) with no key needed. Add a Claude key below to use Claude instead.</div></div>
        </div>
      ) : null}
      {s.ai.hasChatKey ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border p-4">
          <Icon icon="lucide:key-round" className="h-5 w-5 text-kelp" />
          <div className="flex-1 text-sm"><div className="font-medium">Claude key connected</div><div className="font-mono text-xs text-muted-foreground">•••• {s.ai.keyHint}{s.ai.chatModel ? ` · ${s.ai.chatModel}` : ""}</div></div>
          <Button variant="outline" size="sm" onClick={() => test.mutate(undefined, { onSuccess: (r) => (r.ok ? toast.success(r.message) : toast.error(r.message)), onError: (e) => toast.error(errMessage(e)) })} disabled={test.isPending} data-testid="button-test-ai"><Icon icon={test.isPending ? "lucide:loader-circle" : "lucide:plug-zap"} className={test.isPending ? "animate-spin" : ""} />Test</Button>
          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => delK.mutate(undefined, { onSuccess: (ai) => { patchAi(ai); toast.success("Key removed"); }, onError: (e) => toast.error(errMessage(e)) })} data-testid="button-remove-ai">Remove</Button>
        </div>
      ) : null}
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>Claude API key</Label><Input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" data-testid="input-ai-key" /></div>
          <div className="space-y-1"><Label>Model <span className="text-muted-foreground">(optional)</span></Label><Input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Default" data-testid="input-ai-model" /></div>
        </div>
        <Button onClick={() => setK.mutate({ data: { provider: "anthropic", apiKey: key.trim(), model: model.trim() || undefined } }, { onSuccess: (ai) => { patchAi(ai); setKey(""); toast.success("Key saved. The assistant is ready."); }, onError: (e) => toast.error(errMessage(e)) })} disabled={key.trim().length < 8 || setK.isPending} data-testid="button-save-ai">{s.ai.hasChatKey ? "Replace key" : "Save key"}</Button>
      </div>
    </Section>
  );
}

function FocusSection({ s, save }: { s: Settings; save: (p: SettingsUpdate) => void }) {
  const cats = useListFocusCategories();
  const block = useGetFocusBlocklist({ query: { queryKey: getGetFocusBlocklistQueryKey(), refetchInterval: 60000 } });
  const [site, setSite] = useState("");
  const f = s.focus;
  const set = (p: Partial<Settings["focus"]>) => save({ focus: { ...f, ...p } });
  return (
    <Section id="focus" title="Focus mode" sub="Quiet the noisy corners of the web. Enforced by the Cove browser extension.">
      <Row label="Focus mode" hint={block.data ? (block.data.active ? `Active now · ${block.data.reason}` : block.data.reason) : undefined}><Switch checked={f.enabled} onCheckedChange={(v) => set({ enabled: v })} data-testid="switch-focus" /></Row>
      <div>
        <div className="mb-2 text-sm font-medium">Block these kinds of sites</div>
        <div className="flex flex-wrap gap-2">
          {cats.isLoading && <div className="shimmer h-8 w-64 rounded-full bg-muted" />}
          {cats.data?.map((c) => {
            const on = f.categories.includes(c.id);
            return <button key={c.id} title={c.sites.slice(0, 6).join(", ")} onClick={() => set({ categories: on ? f.categories.filter((x) => x !== c.id) : [...f.categories, c.id] })} className={cn("rounded-full border px-3 py-1.5 text-sm transition", on ? "border-primary bg-primary/10 font-medium text-foreground" : "hover:border-primary/40")} data-testid={`focus-cat-${c.id}`}>{c.label} <span className="text-xs text-muted-foreground">{c.sites.length}</span></button>;
          })}
        </div>
      </div>
      <div>
        <div className="mb-2 text-sm font-medium">Your own distractions</div>
        <div className="flex gap-2"><Input value={site} onChange={(e) => setSite(e.target.value)} placeholder="reddit.com" onKeyDown={(e) => { if (e.key === "Enter" && site.trim()) { set({ customSites: [...f.customSites, site.trim()] }); setSite(""); } }} data-testid="input-focus-site" /><Button variant="outline" onClick={() => { if (site.trim()) { set({ customSites: [...f.customSites, site.trim()] }); setSite(""); } }} data-testid="button-add-focus-site">Add</Button></div>
        <div className="mt-2 flex flex-wrap gap-1.5">{f.customSites.map((x) => <button key={x} onClick={() => set({ customSites: f.customSites.filter((y) => y !== x) })} className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs hover:bg-destructive/10 hover:text-destructive" data-testid={`focus-site-${x}`}>{x}<Icon icon="lucide:x" className="h-3 w-3" /></button>)}</div>
      </div>
      <div className="rounded-2xl border p-4">
        <Row label="Only on a schedule" hint="Otherwise focus mode is on whenever enabled."><Switch checked={f.schedule.enabled} onCheckedChange={(v) => set({ schedule: { ...f.schedule, enabled: v } })} data-testid="switch-focus-schedule" /></Row>
        {f.schedule.enabled && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <div className="flex gap-1">{DAYS.map((d, i) => { const on = f.schedule.days.includes(i); return <button key={d} onClick={() => set({ schedule: { ...f.schedule, days: on ? f.schedule.days.filter((x) => x !== i) : [...f.schedule.days, i].sort() } })} className={cn("h-9 w-10 rounded-lg text-xs font-medium transition", on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")} data-testid={`focus-day-${i}`}>{d}</button>; })}</div>
            <Input type="time" value={f.schedule.start} onChange={(e) => set({ schedule: { ...f.schedule, start: e.target.value } })} className="w-28" data-testid="input-focus-start" />
            <span className="text-sm text-muted-foreground">to</span>
            <Input type="time" value={f.schedule.end} onChange={(e) => set({ schedule: { ...f.schedule, end: e.target.value } })} className="w-28" data-testid="input-focus-end" />
          </div>
        )}
      </div>
      {block.data && block.data.domains.length > 0 && <div className="text-xs text-muted-foreground">Currently blocking {block.data.domains.length} sites: {block.data.domains.slice(0, 8).join(", ")}{block.data.domains.length > 8 ? "…" : ""}</div>}
    </Section>
  );
}

function TokensSection() {
  const qc = useQueryClient();
  const list = useListApiTokens();
  const create = useCreateApiToken();
  const revoke = useRevokeApiToken();
  const [name, setName] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [rev, setRev] = useState<string | null>(null);
  return (
    <Section id="tokens" title="Browser extension & desktop" sub="Personal access tokens let the Cove extension and desktop app reach your library.">
      <ol className="space-y-2 rounded-2xl bg-muted/50 p-4 text-sm">
        <li><span className="font-mono text-primary">1</span>  <a href={EXTENSION_DOWNLOAD_URL} className="font-medium text-primary underline" data-testid="link-download-extension">Download the extension</a>, unzip it, then load it in Chrome or Edge (chrome://extensions, Developer mode, Load unpacked → pick the unzipped folder).</li>
        <li><span className="font-mono text-primary">2</span>  Paste the server URL: <button onClick={() => { copyText(window.location.origin); toast.success("Copied"); }} className="rounded bg-card px-1.5 font-mono text-xs" data-testid="button-copy-server-url">{window.location.origin}</button></li>
        <li><span className="font-mono text-primary">3</span>  Create a token below and paste it in.</li>
      </ol>
      {secret && (
        <div className="rounded-2xl border-2 border-dawn/50 bg-dawn/10 p-4">
          <div className="text-sm font-medium">Copy this token now. It won't be shown again.</div>
          <div className="mt-2 flex gap-2"><Input readOnly value={secret} className="font-mono text-xs" data-testid="text-token-secret" /><Button onClick={() => { copyText(secret); toast.success("Token copied"); }} data-testid="button-copy-token"><Icon icon="lucide:copy" /></Button></div>
          <button onClick={() => setSecret(null)} className="mt-2 text-xs text-muted-foreground underline">I've saved it</button>
        </div>
      )}
      <div className="flex gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Chrome on work laptop" maxLength={60} data-testid="input-token-name" />
        <Button onClick={() => create.mutate({ data: { name: name.trim() } }, { onSuccess: (r) => { setSecret(r.secret); setName(""); qc.invalidateQueries({ queryKey: getListApiTokensQueryKey() }); }, onError: (e) => toast.error(errMessage(e)) })} disabled={!name.trim() || create.isPending} data-testid="button-create-token">Create token</Button>
      </div>
      {list.isLoading ? <RowSkeletons n={2} /> : (
        <div className="divide-y rounded-2xl border">
          {list.data?.length === 0 && <div className="p-4 text-sm text-muted-foreground">No tokens yet.</div>}
          {list.data?.map((t) => (
            <div key={t.id} className="flex items-center gap-3 p-3 text-sm" data-testid={`row-token-${t.id}`}>
              <Icon icon="lucide:key" className="h-4 w-4 text-muted-foreground" />
              <div className="flex-1"><div className="font-medium">{t.name}</div><div className="font-mono text-xs text-muted-foreground">{tokenPrefixLabel(t.prefix)} · used {ago(t.lastUsedAt)}</div></div>
              <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setRev(t.id)} data-testid={`button-revoke-token-${t.id}`}>Revoke</Button>
            </div>
          ))}
        </div>
      )}
      <Confirm open={rev !== null} onOpenChange={(o) => !o && setRev(null)} title="Revoke this token?" body="Anything using it will stop syncing." confirmLabel="Revoke" onConfirm={() => rev && revoke.mutate({ id: rev }, { onSuccess: () => { toast.success("Token revoked"); qc.invalidateQueries({ queryKey: getListApiTokensQueryKey() }); }, onError: (e) => toast.error(errMessage(e)) })} />
    </Section>
  );
}

function DeviceSection() {
  const { data: groups } = useListGroups();
  const { hidden, toggle } = useHiddenGroups();
  return (
    <Section id="device" title="This device" sub="Choose which groups show on Home here. Handy for keeping Work off the family laptop. Stored only on this device.">
      <div className="grid gap-2 sm:grid-cols-2">
        {groups?.map((g) => (
          <label key={g.id} className="flex cursor-pointer items-center gap-3 rounded-2xl border p-3">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg text-white" style={{ background: g.color ?? "hsl(var(--primary))" }}><Icon icon={g.icon ?? "lucide:anchor"} className="h-3.5 w-3.5" /></span>
            <span className="flex-1 text-sm font-medium">{g.name}</span>
            <Switch checked={!hidden.includes(g.id)} onCheckedChange={() => toggle(g.id)} data-testid={`switch-device-group-${g.id}`} />
          </label>
        ))}
        {groups?.length === 0 && <p className="text-sm text-muted-foreground">No groups yet.</p>}
      </div>
    </Section>
  );
}

/** Press-to-record control: focus it and press the key combination you want. */
function ShortcutRecorder({ value, onSave, disabled }: { value: string; onSave: (shortcut: string) => Promise<void>; disabled?: boolean }) {
  const [recording, setRecording] = useState(false);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);

  const stop = () => { setRecording(false); setPreview(""); void pauseSpotlightShortcut(false); };
  useEffect(() => () => { void pauseSpotlightShortcut(false); }, []);

  const onKeyDown = async (e: React.KeyboardEvent) => {
    if (!recording) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.code === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) { stop(); return; }
    const r = shortcutFromEvent(e.nativeEvent);
    if (r.kind === "partial") { setPreview(r.label); return; }
    if (r.kind === "invalid") { setPreview(r.label); setError(r.reason); return; }
    setPreview(r.label);
    setError("");
    setBusy(true);
    try {
      await onSave(r.shortcut);
      stop();
      ref.current?.blur();
    } catch (err) {
      setError(typeof err === "string" ? err : errMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-start gap-1.5 sm:items-end">
      <button
        ref={ref}
        type="button"
        disabled={disabled || busy}
        onClick={() => { setError(""); setRecording(true); void pauseSpotlightShortcut(true); }}
        onKeyDown={onKeyDown}
        onBlur={() => { if (recording) stop(); }}
        className={cn(
          "inline-flex h-10 min-w-56 items-center justify-center gap-2 rounded-xl border px-4 font-mono text-sm transition",
          recording ? "border-primary bg-primary/10 text-primary ring-2 ring-primary/30" : "border-border bg-card hover:border-primary/40",
          (disabled || busy) && "opacity-60",
        )}
        aria-label={recording ? "Press the new shortcut" : `Shortcut ${prettyShortcut(value)}. Click to change`}
        data-testid="button-record-shortcut"
      >
        <Icon icon={recording ? "lucide:keyboard" : "lucide:command"} className="h-4 w-4" />
        {recording ? (preview || <span className="font-sans text-xs">Press keys… (Esc to cancel)</span>) : prettyShortcut(value)}
      </button>
      {error && <p className="max-w-72 text-xs text-destructive sm:text-right" role="alert" data-testid="text-shortcut-error">{error}</p>}
    </div>
  );
}

type DesktopDownload = { name: string; platform: "windows" | "mac"; label: string; size: number; updatedAt: string; url?: string };
const THIS_PLATFORM: "windows" | "mac" | "other" =
  typeof navigator === "undefined" ? "other" : /mac/i.test(navigator.platform) ? "mac" : /win/i.test(navigator.platform) ? "windows" : "other";
const mb = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;

/** Step 1: one download button per platform (newest installer from this Cove server). */
function DesktopDownloads() {
  const [data, setData] = useState<{ files: DesktopDownload[]; releasesUrl: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch(`${BASE}/api/desktop/downloads`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setData)
      .catch(() => setFailed(true));
  }, []);
  if (failed) return <p className="text-sm text-muted-foreground">Couldn't load the downloads. Refresh to try again.</p>;
  if (!data) return <RowSkeletons n={1} />;
  // Server lists .exe before .msi, so the first match per platform is the preferred installer.
  const pick = (p: "windows" | "mac") => data.files.find((f) => f.platform === p);
  const platforms: ["windows" | "mac", string][] = [["windows", "Download for Windows"], ["mac", "Download for Mac"]];
  const primary: "windows" | "mac" = THIS_PLATFORM === "mac" ? "mac" : "windows";
  const any = data.files.length > 0;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {platforms.map(([p, label]) => {
          const f = pick(p);
          const variant = p === primary ? "default" : "outline";
          if (!f) {
            return (
              <Button key={p} size="sm" variant={variant} disabled title="No installer on this server yet" data-testid={`button-download-${p}`}>
                <Icon icon="lucide:download" />{label}
              </Button>
            );
          }
          return (
            <Button key={p} size="sm" variant={variant} asChild data-testid={`button-download-${p}`}>
              <a href={f.url ?? `${BASE}/api/desktop/downloads/${encodeURIComponent(f.name)}`} download={f.name} title={f.size ? `${f.name} · ${mb(f.size)}` : f.name}>
                <Icon icon="lucide:download" />{label}
              </a>
            </Button>
          );
        })}
      </div>
      {!any && !data.releasesUrl && (
        <p className="text-xs text-muted-foreground" data-testid="text-no-desktop-downloads">
          No installers on this server yet. Whoever runs your Cove can add them (see “Desktop app downloads” in the README).
        </p>
      )}
      {data.releasesUrl && (
        <a href={data.releasesUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline-offset-4 hover:underline" data-testid="link-desktop-releases">
          All releases <Icon icon="lucide:external-link" className="h-3 w-3" />
        </a>
      )}
      {any && (
        <p className="text-xs text-muted-foreground">
          Not code-signed yet. Windows: choose “More info → Run anyway”. macOS: right-click Cove in Applications and choose Open the first time.
        </p>
      )}
    </div>
  );
}

const TRAY_BLURB = "The Cove tray app lives in your system tray (menu bar on Mac). Press the global shortcut over any app to search your links, without a browser tab open.";

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm font-medium"><span className="font-mono text-xs text-muted-foreground">{n}</span>{title}</div>
      {children}
    </div>
  );
}

type TrayState =
  | { kind: "checking" }
  | { kind: "missing" }
  | { kind: "found"; tray: TrayApp };

/** Finds the tray app on this computer and connects it to this Cove, so nobody types the address. */
function TrayConnection() {
  const desktop = isDesktop();
  const [state, setState] = useState<TrayState>({ kind: "checking" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** Set when the user clicked Connect, so we can confirm once the app approves. */
  const requested = useRef(false);
  /** Bumped on Connect, so a status check that started earlier can't overwrite the newer state. */
  const generation = useRef(0);

  const check = async () => {
    const started = generation.current;
    const tray = await findTrayApp();
    if (started !== generation.current) return;
    setState(tray ? { kind: "found", tray } : { kind: "missing" });
    if (!requested.current) return;
    if (tray?.status.connected) {
      requested.current = false;
      setBusy(false);
      setError("");
      toast.success(`Tray app connected. Press ${tray.status.shortcutLabel} anywhere to search.`);
    } else if (tray && !tray.status.pending) {
      // The approval window was closed or declined.
      requested.current = false;
      setBusy(false);
      setError("The connection wasn't approved in the Cove app.");
    }
  };

  const waiting = state.kind === "found" && state.tray.status.pending;
  useEffect(() => {
    if (desktop) return;
    void check();
    // Poll faster while the app is waiting for the user to approve.
    const timer = setInterval(() => { if (document.visibilityState === "visible") void check(); }, waiting || busy ? 1500 : 5000);
    window.addEventListener("focus", check);
    return () => { clearInterval(timer); window.removeEventListener("focus", check); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop, waiting, busy]);

  if (desktop) {
    return (
      <div className="space-y-1 rounded-2xl border p-5" data-testid="card-tray-app">
        <div className="flex items-center gap-2 font-medium">
          <span className="h-2 w-2 rounded-full bg-kelp" />Tray app · <span data-testid="status-tray">Connected</span>
        </div>
        <p className="text-sm text-muted-foreground">You're in the Cove desktop app, so it's using this Cove.</p>
      </div>
    );
  }

  const connect = async () => {
    if (state.kind !== "found") return;
    generation.current += 1;
    setBusy(true);
    setError("");
    try {
      const status = await connectTrayApp(state.tray.port);
      setState({ kind: "found", tray: { ...state.tray, status } });
      if (status.connected) {
        setBusy(false);
        toast.success(`Tray app connected. Press ${status.shortcutLabel} anywhere to search.`);
      } else {
        requested.current = true;
      }
    } catch (err) {
      requested.current = false;
      setError(errMessage(err));
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (state.kind !== "found") return;
    generation.current += 1;
    setBusy(true);
    setError("");
    try {
      const status = await disconnectTrayApp(state.tray.port);
      setState({ kind: "found", tray: { ...state.tray, status } });
      toast.success("Tray app disconnected.");
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const status = state.kind === "found" ? state.tray.status : null;
  const connected = !!status?.connected;
  const label = connected ? "Connected" : state.kind === "checking" ? "Checking…" : waiting ? "Waiting for approval" : "Not connected";
  const hint =
    state.kind === "checking" ? "Looking for the Cove tray app on this computer…"
    : state.kind === "missing" ? "The tray app isn't running on this computer. Install it, start it, then click Connect tray app."
    : connected ? `Search and Jump is using this Cove. Press ${status!.shortcutLabel} anywhere to search.`
    : waiting ? "Check the Cove window that just opened and click Connect."
    : status?.configured ? "The tray app is running but connected to a different Cove."
    : "The tray app is running. Connect it to this Cove so you don't have to type the address.";

  const connectClick = () => {
    if (state.kind === "found") void connect();
    else { setState({ kind: "checking" }); void check(); }
  };

  return (
    <div className="space-y-4 rounded-2xl border p-5" data-testid="card-tray-app">
      <div className="space-y-1">
        <div className="flex items-center gap-2 font-medium">
          <span className={cn("h-2 w-2 rounded-full", connected ? "bg-kelp" : waiting ? "bg-dawn" : "bg-muted-foreground/60")} />
          Tray app · <span data-testid="status-tray">{label}</span>
        </div>
        <p className="text-sm text-muted-foreground">{TRAY_BLURB}</p>
      </div>
      <Step n={1} title="Get the app"><DesktopDownloads /></Step>
      <Step n={2} title="Connect">
        <Button size="sm" variant="outline" onClick={connectClick} disabled={busy || waiting || connected || state.kind === "checking"} data-testid="button-connect-tray">
          <Icon icon={busy || waiting ? "lucide:loader" : connected ? "lucide:circle-check" : "lucide:plug"} className={cn((busy || waiting) && "animate-spin")} />
          {connected ? "Tray app connected" : "Connect tray app"}
        </Button>
        <p className="text-xs text-muted-foreground">{hint}</p>
        {error && <p className="text-xs text-destructive" role="alert" data-testid="text-tray-error">{error}</p>}
        {state.kind === "missing" && (
          <p className="text-xs text-muted-foreground">
            Running but not found? Safari and some privacy settings block websites from reaching apps on your computer. Use Chrome, Edge or Firefox for this step,
            or connect from the tray app's own window.
          </p>
        )}
      </Step>
      {connected && (
        <div className="border-t pt-3">
          <button
            type="button"
            onClick={() => void disconnect()}
            disabled={busy}
            className="text-xs text-muted-foreground underline-offset-4 hover:text-destructive hover:underline disabled:opacity-50"
            data-testid="button-disconnect-tray"
          >
            Disconnect tray app
          </button>
        </div>
      )}
    </div>
  );
}

/** While links are still being understood the card re-checks every few seconds, so the progress moves by itself. */
const INDEXING_POLL_MS = 5_000;

/** What "Meaning-based search" is, whether this server has it, and how far along it is. */
function MeaningSearch({ st }: { st: SearchStatus | undefined }) {
  const qc = useQueryClient();
  const { data: me } = useGetMe();
  const reindex = useReindexSearch();
  const enabled = !!st?.semanticEnabled;
  const understood = st?.embeddedDials ?? 0;
  const total = st?.totalDials ?? 0;
  const state = !st ? "checking" : !enabled ? "off" : understood < total ? "indexing" : "on";
  const chip = { checking: "Checking…", off: "Off", indexing: `Indexing ${understood} of ${total}`, on: "On" }[state];
  const startIndexing = () => {
    reindex.mutateAsync().then(
      (r) => {
        toast.success(r.queued ? `Indexing ${r.queued} link${r.queued === 1 ? "" : "s"}. This can take a few minutes.` : "Nothing to index right now. Links still being fetched are added when they finish.");
        void qc.invalidateQueries({ queryKey: getGetSearchStatusQueryKey() });
      },
      (e) => { toast.error(errMessage(e, "Couldn't start indexing")); },
    );
  };
  return (
    <div className="rounded-2xl border bg-card/50 p-4" data-testid="card-semantic-search">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-medium">Search by meaning</div>
          <p className="mt-1 text-xs text-muted-foreground">
            Find a link by what it's about, not only the words in it. Searching “cheap flights” can also find a saved page called “Budget airlines”.
          </p>
        </div>
        <span
          className={cn("inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium", state === "on" ? "bg-kelp/12 text-kelp" : state === "indexing" ? "bg-primary/12 text-primary" : "bg-secondary text-secondary-foreground")}
          data-testid="pill-semantic"
        >
          {chip}
        </span>
      </div>
      {state === "off" && (
        <div className="mt-3 space-y-2 text-xs text-muted-foreground">
          <p>Not set up on this server. Search still works on titles, notes, tags and page text.</p>
          {me?.isSuperadmin && (
            <details className="rounded-lg bg-muted/60 px-3 py-2" data-testid="details-semantic-admin">
              <summary className="cursor-pointer font-medium text-foreground">For admins</summary>
              <p className="mt-2">
                Set <code className="font-mono">EMBEDDINGS_API_KEY</code> on the server (any OpenAI-compatible embeddings service; optionally <code className="font-mono">EMBEDDINGS_BASE_URL</code> and <code className="font-mono">EMBEDDINGS_MODEL</code>) and restart it.
                Link titles, notes and page text are sent to that service to be indexed.
              </p>
            </details>
          )}
        </div>
      )}
      {state === "indexing" && (
        <div className="mt-3">
          <div role="progressbar" aria-label="Links understood" aria-valuemin={0} aria-valuemax={total} aria-valuenow={understood} className="h-1.5 overflow-hidden rounded-full bg-muted" data-testid="progress-semantic">
            <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.min(100, (understood / Math.max(1, total)) * 100)}%` }} />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{understood} of {total} links understood so far. New links are added automatically.</span>
            <Button variant="outline" size="sm" onClick={startIndexing} disabled={reindex.isPending} data-testid="button-reindex">Index my links</Button>
          </div>
        </div>
      )}
      {state === "on" && <p className="mt-3 text-xs text-muted-foreground">All {total} links can be found by meaning.</p>}
    </div>
  );
}

/** Add a site to the hidden list by hand. */
function HideSiteForm({ hide }: { hide: (domain: string) => Promise<void> }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!value.trim() || busy) return;
    setBusy(true);
    try {
      await hide(value.trim());
      setValue("");
      setError(null);
    } catch (err) {
      setError(errMessage(err, "Couldn't hide that site"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="mt-3 flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <Input value={value} onChange={(e) => { setValue(e.target.value); setError(null); }} placeholder="Paste a site, like news.example.com" aria-label="Site to hide from search" aria-invalid={!!error} data-testid="input-hide-site" />
        {error && <p role="alert" className="mt-1 text-xs text-destructive" data-testid="text-hide-site-error">{error}</p>}
      </div>
      <Button type="submit" variant="outline" disabled={!value.trim() || busy} data-testid="button-hide-site">Hide site</Button>
    </form>
  );
}

function SearchSection() {
  const qc = useQueryClient();
  const status = useGetSearchStatus({
    query: {
      queryKey: getGetSearchStatusQueryKey(),
      refetchInterval: (q) => (q.state.data?.semanticEnabled && q.state.data.embeddedDials < q.state.data.totalDials ? INDEXING_POLL_MS : false),
    },
  });
  const sites = useHiddenSites();
  const st = status.data;
  return (
    <Section id="search" title="Search" sub="How Spotlight finds your links. Try “quoted phrases”, a OR b, -exclude, has:note and lang:de.">
      <MeaningSearch st={st} />
      <Row label="Search index" hint={st ? `${st.indexedDials} of ${st.totalDials} links indexed, including page text.` : "Checking…"}>
        <span />
      </Row>
      <div>
        <div className="text-sm font-medium">Hidden sites</div>
        <div className="text-xs text-muted-foreground">
          Sites that never show up in search. Hiding a site hides its subdomains too. You can also hide a link's site from its details, or from a Spotlight result.
        </div>
        <HideSiteForm hide={sites.hide} />
        <div className="mt-3 flex flex-wrap gap-2">
          {sites.hidden.length === 0 && <span className="text-xs text-muted-foreground">None</span>}
          {sites.hidden.map((d) => (
            <span key={d} className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs" data-testid={`blocked-domain-${d}`}>
              {d}
              <button onClick={() => void sites.show(d)} className="text-muted-foreground hover:text-foreground" aria-label={`Show ${d} again`}>
                <Icon icon="lucide:x" className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      </div>
      <Row label="Recent searches" hint="Shown when you open Spotlight.">
        <Button variant="outline" size="sm" onClick={() => void clearSearchHistory().then(() => { toast.success("Search history cleared"); void qc.invalidateQueries({ queryKey: ["/api/search/history"] }); })} data-testid="button-clear-search-history">
          Clear history
        </Button>
      </Row>
    </Section>
  );
}

function SpotlightSection({ s, save }: { s: Settings; save: (p: SettingsUpdate) => void }) {
  const desktop = isDesktop();
  const [registered, setRegistered] = useState<string>(s.spotlightShortcut);
  // In a browser tab the tray app owns the shortcut; show what it really has registered.
  const [trayShortcut, setTrayShortcut] = useState<string | null>(null);
  useEffect(() => {
    if (desktop) getSpotlightShortcut().then((r) => { if (r) setRegistered(r); }).catch(() => undefined);
    else findTrayApp().then((t) => { if (t?.status.shortcut) setTrayShortcut(t.status.shortcut); }).catch(() => undefined);
  }, [desktop]);
  const apply = async (shortcut: string) => {
    if (desktop) await setSpotlightShortcut(shortcut); // throws a readable message if it's taken
    save({ spotlightShortcut: shortcut });
    setRegistered(shortcut);
    toast.success(desktop ? `Search and Jump is now ${prettyShortcut(shortcut)}` : "Shortcut saved");
  };
  return (
    <Section id="spotlight" title="Spotlight & desktop" sub="Find any link from anywhere. In the app, press Ctrl/Cmd + K.">
      <TrayConnection />
      <Row label="Global shortcut" hint={desktop ? "Click, then press the keys you want. You can also change it from the tray icon." : (trayShortcut ? "Set by the tray app on this computer. To change it, right-click the Cove tray icon → Change shortcut…" : "The tray app sets this. Start the Cove tray app, then change it from its tray icon → Change shortcut…")}>
        {desktop ? <ShortcutRecorder value={registered} onSave={apply} /> : (
          <span className="inline-flex h-10 min-w-56 items-center justify-center gap-2 rounded-xl border bg-card px-4 font-mono text-sm" data-testid="text-tray-shortcut">
            <Icon icon="lucide:command" className="h-4 w-4" />
            {trayShortcut ? prettyShortcut(trayShortcut) : "Tray app not found"}
          </span>
        )}
      </Row>
    </Section>
  );
}

function AccountSection() {
  const user = useAccount();
  const signOut = useSignOut();
  const name = user.name || "You";
  return (
    <Section id="account" title="Account">
      <div className="flex items-center gap-4">
        <Avatar className="h-14 w-14"><AvatarImage src={user.imageUrl} /><AvatarFallback>{name.slice(0, 2).toUpperCase()}</AvatarFallback></Avatar>
        <div className="min-w-0 flex-1 break-words"><div className="font-medium" data-testid="text-account-name">{name}</div><div className="text-sm text-muted-foreground">{user.email}</div><div className="text-xs text-muted-foreground">Member since {user.createdAt ? new Date(user.createdAt).toLocaleDateString() : "…"}</div></div>
        <Button variant="outline" className="shrink-0" onClick={() => signOut({ redirectUrl: BASE || "/" })} data-testid="button-signout"><Icon icon="lucide:log-out" />Sign out</Button></div>
      <Row label="Password" hint="We'll email you a one-time code to set a new password.">
        <Button variant="outline" asChild data-testid="link-reset-password">
          <a href={`/recover${user.email ? `#login=${encodeURIComponent(user.email)}` : ""}`}><Icon icon="lucide:key-round" />Reset password</a>
        </Button>
      </Row>
    </Section>
  );
}

function RefreshTilesRow() {
  const qc = useQueryClient();
  const start = useRefreshDialLayouts();
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useJobPoll(jobId, (j) => {
    void qc.invalidateQueries({ queryKey: ["/api/dials"] });
    void qc.invalidateQueries({ queryKey: ["/api/groups"] });
    toast.success(j.total ? `Tile pictures refreshed for ${j.processed - j.failed} of ${j.total} links` : "Every tile already has its page layout");
    setJobId(null);
  });
  const run = (all: boolean) =>
    start.mutate({ data: { all } }, {
      onSuccess: (j) => (isJobActive(j) ? setJobId(j.id) : toast.success("Every tile already has its page layout")),
      onError: (e) => toast.error(errMessage(e)),
    });
  const busy = start.isPending || isJobActive(job);
  return (
    <Row label="Refresh tile pictures" hint="Re-reads each saved page in the background so its minimal tile matches the site's layout. Runs one link at a time and keeps your other details as they are.">
      <div className="flex flex-col items-end gap-2">
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={busy} onClick={() => run(false)} data-testid="button-refresh-tiles"><Icon icon="lucide:refresh-cw" className={cn(busy && "animate-spin")} />Missing only</Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(true)} data-testid="button-refresh-tiles-all">Redo all</Button>
        </div>
        {job && isJobActive(job) && <div className="w-56"><JobProgress job={job} /></div>}
      </div>
    </Row>
  );
}

function RetakePicturesRow({ available }: { available: boolean }) {
  const qc = useQueryClient();
  const start = useRetakeDialPictures();
  const [jobId, setJobId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const job = useJobPoll(jobId, (j) => {
    void qc.invalidateQueries({ queryKey: ["/api/dials"] });
    void qc.invalidateQueries({ queryKey: ["/api/groups"] });
    toast.success(j.total ? `Checked ${j.processed} of ${j.total} links for a fresh picture` : "No links need a new picture");
    setJobId(null);
  });
  const run = () =>
    start.mutate(undefined, {
      onSuccess: (j) => (isJobActive(j) ? setJobId(j.id) : toast.success("No links need a new picture")),
      onError: (e) => toast.error(errMessage(e)),
    });
  const busy = start.isPending || isJobActive(job);
  return (
    <Row
      label="Retake all pictures"
      hint={available ? "Takes a fresh screenshot of every link in the background, one at a time so new links aren't held up. Pictures you uploaded, linked or captured yourself stay as they are. A large library takes a while." : "Not available: the server has no capture browser configured (SmartBrowz)."}
    >
      <div className="flex flex-col items-end gap-2">
        <Button variant="outline" size="sm" disabled={!available || busy} onClick={() => setConfirm(true)} data-testid="button-retake-all"><Icon icon="lucide:camera" className={cn(busy && "animate-pulse")} />Retake all</Button>
        {job && isJobActive(job) && <div className="w-56"><JobProgress job={job} /></div>}
      </div>
      <Confirm
        open={confirm}
        onOpenChange={setConfirm}
        title="Retake every tile picture?"
        body="Cove opens each link in a cloud browser and saves a fresh screenshot. Pictures you uploaded, linked or captured yourself are kept, and so is an existing screenshot when a new one can't be taken."
        confirmLabel="Retake all"
        destructive={false}
        onConfirm={run}
      />
    </Row>
  );
}

export default function SettingsPage() {
  const qc = useQueryClient();
  const { settings: s } = useAppearance();
  const update = useUpdateSettings();
  const mutRef = useRef(update.mutate);
  mutRef.current = update.mutate;
  const [active, setActive] = useState<string>("appearance");

  useEffect(() => {
    const h = window.location.hash.slice(1);
    if (h) setTimeout(() => document.getElementById(h)?.scrollIntoView({ behavior: "smooth" }), 250);
  }, []);
  useEffect(() => { FONTS.forEach(loadFont); }, []);

  const save = (patch: SettingsUpdate) => {
    const prev = qc.getQueryData<Settings>(getGetSettingsQueryKey());
    qc.setQueryData(getGetSettingsQueryKey(), (o: Settings | undefined) => (o ? ({ ...o, ...patch } as Settings) : o));
    mutRef.current({ data: patch }, {
      onSuccess: (n) => { qc.setQueryData(getGetSettingsQueryKey(), n); if (patch.focus) qc.invalidateQueries({ queryKey: getGetFocusBlocklistQueryKey() }); },
      onError: (e) => { qc.setQueryData(getGetSettingsQueryKey(), prev); toast.error(errMessage(e, "Couldn't save that setting")); },
    });
  };

  const header = <PageHeader eyebrow="Make it yours" title="Settings" />;

  if (!s) return <div className="max-w-5xl">{header}<div className="space-y-4">{[0, 1, 2].map((i) => <div key={i} className="shimmer h-64 rounded-3xl bg-muted" />)}</div></div>;

  return (
    <div className="max-w-5xl">
    {header}
    <div className="flex gap-10">
      <nav className="sticky top-10 hidden h-fit w-48 shrink-0 space-y-0.5 md:block">
        <div className="eyebrow mb-3 px-3">Sections</div>
        {SECTIONS.map(([id, l, i]) => (
          <a key={id} href={`#${id}`} onClick={(e) => { e.preventDefault(); setActive(id); document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }); }} className={cn("flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-sm transition", active === id ? "bg-card font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")} data-testid={`link-settings-${id}`}>
            <Icon icon={i} className="h-4 w-4" />{l}
          </a>
        ))}
      </nav>
      <div className="min-w-0 flex-1 space-y-6">
        <Section id="appearance" title="Appearance" sub="Pick a theme. Cove re-tints everything (wallpaper, tiles, icon) instantly, on every device you use.">
          <ThemesPanel s={s} save={save} />
          <Row label="Tile pictures" hint="Minimal draws each page as a calm, text-free preview in the site's colour. Pictures you upload, link or capture yourself always show as they are.">
            <Seg value={s.thumbStyle} options={[["minimal", "Minimal"], ["soft", "Soft"], ["picture", "Page picture"]]} onChange={(v) => save({ thumbStyle: v })} testid="seg-thumbs" />
          </Row>
          <Row label="Tile style" hint={DIAL_STYLES.find((x) => x.id === (s.dialStyle ?? "flip"))?.hint ?? ""}>
            <Seg value={s.dialStyle ?? "flip"} options={DIAL_STYLES.map((x) => [x.id, x.label] as [DialStyle, string])} onChange={(v) => save({ dialStyle: v })} testid="seg-dial-style" />
          </Row>
          <RefreshTilesRow />
          <RetakePicturesRow available={!!s.pageCaptureAvailable} />
          <Row label="Accent colour" hint="Use the theme's own colour, or pick one to override it.">
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={() => save({ accent: "theme" })} className={cn("rounded-full border px-3 py-1.5 text-xs font-medium transition", (s.accent === "theme" || !s.accent) && "border-primary bg-primary/10 text-primary")} data-testid="accent-theme">Theme</button>
              {ACCENTS.map((a) => <button key={a.id} onClick={() => save({ accent: a.id })} title={a.label} aria-label={a.label} className={cn("h-7 w-7 rounded-full ring-offset-2 ring-offset-card transition hover:scale-110", s.accent === a.id && "ring-2 ring-foreground/60")} style={{ background: a.hex }} data-testid={`accent-${a.id}`} />)}
            </div>
          </Row>
          <details className="group rounded-2xl border bg-card/40 p-4">
            <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium">
              <span>Wallpaper <span className="font-normal text-muted-foreground">(Plain uses the theme's own wash)</span></span>
              <Icon icon="lucide:chevron-down" className="h-4 w-4 text-muted-foreground transition group-open:rotate-180" />
            </summary>
            <div className="mt-4 space-y-5">
              <div><div className="mb-2 text-sm font-medium">Light</div><BgPicker value={s.backgroundLight} onChange={(v) => save({ backgroundLight: v })} dark={false} /></div>
              <div><div className="mb-2 text-sm font-medium">Dark</div><BgPicker value={s.backgroundDark} onChange={(v) => save({ backgroundDark: v })} dark /></div>
            </div>
          </details>
          <Row label="Wallpaper strength" hint={`${Math.round(s.backgroundOpacity * 100)}%`}><Slider className="w-56" min={0} max={1} step={0.05} value={[s.backgroundOpacity]} onValueChange={([v]) => qc.setQueryData(getGetSettingsQueryKey(), { ...s, backgroundOpacity: v })} onValueCommit={([v]) => save({ backgroundOpacity: v })} data-testid="slider-bg-opacity" /></Row>
          <div>
            <div className="mb-2 text-sm font-medium">Typeface</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {FONTS.map((f) => <button key={f} onClick={() => save({ fontFamily: f })} className={cn("rounded-xl border p-3 text-left transition hover:border-primary/40", s.fontFamily === f && "border-primary bg-primary/5")} style={{ fontFamily: `'${f}'` }} data-testid={`font-${f}`}><div className="text-xl">Aa</div><div className="truncate text-xs text-muted-foreground">{f}</div></button>)}
            </div>
          </div>
        </Section>
        <Section id="layout" title="Layout" sub="How Home lays out your speed dial.">
          <Row label="Columns" hint={`${s.columns} per row on wide screens`}><Slider className="w-56" min={2} max={12} step={1} value={[s.columns]} onValueChange={([v]) => qc.setQueryData(getGetSettingsQueryKey(), { ...s, columns: v })} onValueCommit={([v]) => save({ columns: v })} data-testid="slider-columns" /></Row>
          <Row label="Density" hint="Also on Home, next to the filter"><Seg value={(s.density ?? "comfortable") as "comfortable" | "compact" | "list"} options={[["comfortable", "Comfortable"], ["compact", "Compact"], ["list", "List"]]} onChange={(v) => save({ density: v })} testid="seg-density" /></Row>
          <Row label="Tile size"><Seg value={s.tileSize} options={[["sm", "Small"], ["md", "Medium"], ["lg", "Large"]]} onChange={(v) => save({ tileSize: v })} testid="seg-tile" /></Row>
          <Row label="Sort tiles"><Seg value={s.sortMode} options={[["manual", "My order"], ["alpha", "A to Z"], ["most_visited", "Most visited"]]} onChange={(v) => save({ sortMode: v })} testid="seg-sort" /></Row>
          <Row label="Compact group picker" hint="Show groups as a dropdown instead of tabs"><Switch checked={s.compactLayout} onCheckedChange={(v) => save({ compactLayout: v })} data-testid="switch-compact" /></Row>
          <Row label="Show titles under tiles"><Switch checked={s.showTitles} onCheckedChange={(v) => save({ showTitles: v })} data-testid="switch-titles" /></Row>
          <Row label="Open links in a new tab"><Switch checked={s.openInNewTab} onCheckedChange={(v) => save({ openInNewTab: v })} data-testid="switch-new-tab" /></Row>
          <Row
            label="Capture real webpage as thumbnail"
            hint={s.pageCaptureAvailable ? "Opens new links in a cloud browser and uses a real screenshot instead of the site's preview image. Slower; falls back to the preview image if the page can't be captured." : "Not available: the server has no capture browser configured (SmartBrowz)."}
          >
            <Switch checked={!!s.realPageCapture && !!s.pageCaptureAvailable} disabled={!s.pageCaptureAvailable} onCheckedChange={(v) => save({ realPageCapture: v })} data-testid="switch-real-capture" />
          </Row>
        </Section>
        <WorkspacesSection />
        <SpotlightSection s={s} save={save} />
        <SearchSection />
        <DeviceSection />
        <AiSection s={s} />
        <FocusSection s={s} save={save} />
        <TokensSection />

        <AccountSection />
      </div>
    </div>
    </div>
  );
}

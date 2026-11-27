import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useClerk, useUser } from "@clerk/react";
import {
  useUpdateSettings, getGetSettingsQueryKey, useSetAiKey, useDeleteAiKey, useTestAiKey, useListFocusCategories, useGetFocusBlocklist,
  getGetFocusBlocklistQueryKey, useListApiTokens, getListApiTokensQueryKey, useCreateApiToken, useRevokeApiToken, useListInvites,
  getListInvitesQueryKey, useCreateInvite, useRevokeInvite, useListGroups, useUpdateWorkspace, useDeleteWorkspace, getListWorkspacesQueryKey,
  type Settings, type SettingsUpdate, type Workspace, type WorkspaceList, type WorkspaceUpdate,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Confirm, Pill, RowSkeletons } from "@/components/common";
import { useAppearance, loadFont } from "@/lib/appearance";
import { ACCENTS, BASE, BG_PRESETS, FONTS, ago, copyText, errMessage, useHiddenGroups } from "@/lib/cove";
import { isDesktop, setSpotlightShortcut, getSpotlightShortcut } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { WORKSPACE_ICONS, useWorkspaces } from "@/lib/workspaces";
import { NewWorkspaceDialog } from "@/components/workspace-switcher";

const SECTIONS = [
  ["appearance", "Appearance", "lucide:palette"], ["layout", "Layout", "lucide:layout-grid"], ["workspaces", "Workspaces", "lucide:layers-2"], ["spotlight", "Spotlight & desktop", "lucide:command"],
  ["device", "This device", "lucide:monitor-smartphone"], ["ai", "AI", "lucide:sparkles"], ["focus", "Focus mode", "lucide:target"],
  ["tokens", "Extension & tokens", "lucide:puzzle"], ["invites", "Invites", "lucide:mail-plus"], ["account", "Account", "lucide:user-round"],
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
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div><div className="text-sm font-medium">{label}</div>{hint && <div className="text-xs text-muted-foreground">{hint}</div>}</div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
function Seg<T extends string>({ value, options, onChange, testid }: { value: T; options: [T, string][]; onChange: (v: T) => void; testid: string }) {
  return (
    <div className="inline-flex rounded-xl bg-muted/70 p-1">
      {options.map(([v, l]) => <button key={v} onClick={() => onChange(v)} className={cn("rounded-lg px-3 py-1.5 text-sm transition", value === v ? "bg-card font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")} data-testid={`${testid}-${v}`}>{l}</button>)}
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
      {s.ai.hasChatKey ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border p-4">
          <Icon icon="lucide:key-round" className="h-5 w-5 text-kelp" />
          <div className="flex-1 text-sm"><div className="font-medium">Claude key connected</div><div className="font-mono text-xs text-muted-foreground">•••• {s.ai.keyHint}{s.ai.chatModel ? ` · ${s.ai.chatModel}` : ""}</div></div>
          <Button variant="outline" size="sm" onClick={() => test.mutate(undefined, { onSuccess: (r) => (r.ok ? toast.success(r.message) : toast.error(r.message)), onError: (e) => toast.error(errMessage(e)) })} disabled={test.isPending} data-testid="button-test-ai"><Icon icon={test.isPending ? "lucide:loader-circle" : "lucide:plug-zap"} className={test.isPending ? "animate-spin" : ""} />Test</Button>
          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => delK.mutate(undefined, { onSuccess: (ai) => { patchAi(ai); toast.success("Key removed"); } })} data-testid="button-remove-ai">Remove</Button>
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
            return <button key={c.id} title={c.sites.slice(0, 6).join(", ")} onClick={() => set({ categories: on ? f.categories.filter((x) => x !== c.id) : [...f.categories, c.id] })} className={cn("rounded-full border px-3 py-1.5 text-sm transition", on ? "border-primary bg-primary/10 text-primary" : "hover:border-primary/40")} data-testid={`focus-cat-${c.id}`}>{c.label} <span className="text-xs opacity-50">{c.sites.length}</span></button>;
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
  const [rev, setRev] = useState<number | null>(null);
  return (
    <Section id="tokens" title="Browser extension & desktop" sub="Personal access tokens let the Cove extension and desktop app reach your library.">
      <ol className="space-y-2 rounded-2xl bg-muted/50 p-4 text-sm">
        <li><span className="font-mono text-primary">1</span>  Load the Cove extension in your browser (chrome://extensions, Developer mode, Load unpacked).</li>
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
              <div className="flex-1"><div className="font-medium">{t.name}</div><div className="font-mono text-xs text-muted-foreground">{t.prefix}… · used {ago(t.lastUsedAt)}</div></div>
              <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setRev(t.id)} data-testid={`button-revoke-token-${t.id}`}>Revoke</Button>
            </div>
          ))}
        </div>
      )}
      <Confirm open={rev !== null} onOpenChange={(o) => !o && setRev(null)} title="Revoke this token?" body="Anything using it will stop syncing." confirmLabel="Revoke" onConfirm={() => rev && revoke.mutate({ id: rev }, { onSuccess: () => { toast.success("Token revoked"); qc.invalidateQueries({ queryKey: getListApiTokensQueryKey() }); } })} />
    </Section>
  );
}

function InvitesSection() {
  const qc = useQueryClient();
  const list = useListInvites();
  const create = useCreateInvite();
  const revoke = useRevokeInvite();
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [days, setDays] = useState("14");
  const link = (code: string) => `${window.location.origin}${BASE}/invite/${code}`;
  const tone: Record<string, string> = { pending: "bg-primary/12 text-primary", used: "bg-kelp/12 text-kelp", expired: "bg-muted text-muted-foreground", revoked: "bg-destructive/10 text-destructive" };
  return (
    <Section id="invites" title="Invites" sub="Cove is invite-only. Bring someone into their own private harbor.">
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_120px_auto]">
        <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email (optional)" data-testid="input-invite-email" />
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" data-testid="input-invite-note" />
        <Select value={days} onValueChange={setDays}><SelectTrigger data-testid="select-invite-expiry"><SelectValue /></SelectTrigger><SelectContent>{["1", "7", "14", "30", "90", "365"].map((d) => <SelectItem key={d} value={d}>{d} day{d === "1" ? "" : "s"}</SelectItem>)}</SelectContent></Select>
        <Button onClick={() => create.mutate({ data: { email: email.trim() || undefined, note: note.trim() || undefined, expiresInDays: Number(days) } }, {
          onSuccess: (inv) => { copyText(link(inv.code)); toast.success("Invite created, link copied"); setEmail(""); setNote(""); qc.invalidateQueries({ queryKey: getListInvitesQueryKey() }); },
          onError: (e) => toast.error(errMessage(e)),
        })} disabled={create.isPending} data-testid="button-create-invite"><Icon icon="lucide:mail-plus" />Invite</Button>
      </div>
      {list.isLoading ? <RowSkeletons n={2} /> : (
        <div className="divide-y rounded-2xl border">
          {list.data?.length === 0 && <div className="p-4 text-sm text-muted-foreground">No invites sent yet.</div>}
          {list.data?.map((i) => (
            <div key={i.id} className="flex flex-wrap items-center gap-3 p-3 text-sm" data-testid={`row-invite-${i.id}`}>
              <span className="font-mono text-xs">{i.code}</span>
              <Pill className={tone[i.status]}>{i.status}</Pill>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{i.usedByEmail ? `joined as ${i.usedByEmail}` : [i.email, i.note].filter(Boolean).join(" · ")}{i.expiresAt && i.status === "pending" ? ` · expires ${ago(i.expiresAt)}` : ""}</span>
              {i.status === "pending" && <>
                <Button size="sm" variant="outline" onClick={() => { copyText(link(i.code)); toast.success("Invite link copied"); }} data-testid={`button-copy-invite-${i.id}`}><Icon icon="lucide:copy" />Copy link</Button>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => revoke.mutate({ id: i.id }, { onSuccess: () => { toast.success("Invite revoked"); qc.invalidateQueries({ queryKey: getListInvitesQueryKey() }); } })} data-testid={`button-revoke-invite-${i.id}`}>Revoke</Button>
              </>}
            </div>
          ))}
        </div>
      )}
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

function SpotlightSection({ s, save }: { s: Settings; save: (p: SettingsUpdate) => void }) {
  const [sc, setSc] = useState(s.spotlightShortcut);
  const [registered, setRegistered] = useState<string | null>(null);
  const desktop = isDesktop();
  useEffect(() => { if (desktop) getSpotlightShortcut().then((r) => { setRegistered(r); if (r) setSc(r); }).catch(() => undefined); }, [desktop]);
  const apply = async () => {
    save({ spotlightShortcut: sc.trim() });
    if (desktop) {
      try { await setSpotlightShortcut(sc.trim()); setRegistered(sc.trim()); toast.success("Shortcut registered"); } catch { toast.error("That shortcut couldn't be registered"); }
    }
  };
  return (
    <Section id="spotlight" title="Spotlight & desktop" sub="Find any link from anywhere. In the app, press Ctrl/Cmd + K.">
      <div className="rounded-2xl bg-gradient-to-br from-primary/10 to-dawn/10 p-5">
        <div className="flex items-center gap-2 font-medium"><Icon icon="lucide:monitor" className="h-4 w-4" />{desktop ? "You're in the Cove desktop app" : "Get the Cove desktop app"}</div>
        <p className="mt-1 text-sm text-muted-foreground">The desktop app for Windows and macOS adds a floating Spotlight you can summon over any window with a global shortcut. Links open as a new tab in the browser you already have open.</p>
        {desktop && registered && <p className="mt-2 font-mono text-xs">Registered: {registered}</p>}
      </div>
      <Row label="Global shortcut" hint="e.g. Control+Space (Windows) or Alt+Space (Option+Space on Mac)">
        <div className="flex gap-2"><Input value={sc} onChange={(e) => setSc(e.target.value)} className="w-56 font-mono text-xs" data-testid="input-shortcut" /><Button variant="outline" onClick={apply} disabled={!sc.trim()} data-testid="button-save-shortcut">Save</Button></div>
      </Row>
    </Section>
  );
}

function AccountSection() {
  const { user } = useUser();
  const { signOut } = useClerk();
  const name = user?.fullName || user?.primaryEmailAddress?.emailAddress || "You";
  return (
    <Section id="account" title="Account">
      <div className="flex items-center gap-4">
        <Avatar className="h-14 w-14"><AvatarImage src={user?.imageUrl} /><AvatarFallback>{name.slice(0, 2).toUpperCase()}</AvatarFallback></Avatar>
        <div className="flex-1"><div className="font-medium" data-testid="text-account-name">{name}</div><div className="text-sm text-muted-foreground">{user?.primaryEmailAddress?.emailAddress}</div><div className="text-xs text-muted-foreground">Member since {user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : "…"}</div></div>
        <Button variant="outline" onClick={() => signOut({ redirectUrl: BASE || "/" })} data-testid="button-signout"><Icon icon="lucide:log-out" />Sign out</Button>
      </div>
    </Section>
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

  if (!s) return <div className="mx-auto max-w-3xl space-y-4">{[0, 1, 2].map((i) => <div key={i} className="shimmer h-64 rounded-3xl bg-muted" />)}</div>;

  return (
    <div className="mx-auto flex max-w-5xl gap-10">
      <nav className="sticky top-10 hidden h-fit w-48 shrink-0 space-y-0.5 md:block">
        <div className="eyebrow mb-3 px-3">Settings</div>
        {SECTIONS.map(([id, l, i]) => (
          <a key={id} href={`#${id}`} onClick={(e) => { e.preventDefault(); setActive(id); document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }); }} className={cn("flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-sm transition", active === id ? "bg-card font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")} data-testid={`link-settings-${id}`}>
            <Icon icon={i} className="h-4 w-4" />{l}
          </a>
        ))}
      </nav>
      <div className="min-w-0 flex-1 space-y-6">
        <h1 className="font-display text-3xl font-semibold md:hidden">Settings</h1>
        <Section id="appearance" title="Appearance" sub="Changes apply instantly.">
          <Row label="Theme"><Seg value={s.themeMode} options={[["light", "Light"], ["dark", "Dark"], ["auto", "Auto"]]} onChange={(v) => save({ themeMode: v })} testid="seg-theme" /></Row>
          <Row label="Accent">
            <div className="flex gap-2">{ACCENTS.map((a) => <button key={a.id} onClick={() => save({ accent: a.id })} title={a.label} className={cn("h-8 w-8 rounded-full ring-offset-2 ring-offset-card transition hover:scale-110", s.accent === a.id && "ring-2 ring-foreground/60")} style={{ background: a.hex }} data-testid={`accent-${a.id}`} />)}</div>
          </Row>
          <div><div className="mb-2 text-sm font-medium">Light background</div><BgPicker value={s.backgroundLight} onChange={(v) => save({ backgroundLight: v })} dark={false} /></div>
          <div><div className="mb-2 text-sm font-medium">Dark background</div><BgPicker value={s.backgroundDark} onChange={(v) => save({ backgroundDark: v })} dark /></div>
          <Row label="Background strength" hint={`${Math.round(s.backgroundOpacity * 100)}%`}><Slider className="w-56" min={0} max={1} step={0.05} value={[s.backgroundOpacity]} onValueChange={([v]) => qc.setQueryData(getGetSettingsQueryKey(), { ...s, backgroundOpacity: v })} onValueCommit={([v]) => save({ backgroundOpacity: v })} data-testid="slider-bg-opacity" /></Row>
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
        </Section>
        <WorkspacesSection />
        <SpotlightSection s={s} save={save} />
        <DeviceSection />
        <AiSection s={s} />
        <FocusSection s={s} save={save} />
        <TokensSection />
        <InvitesSection />
        <AccountSection />
      </div>
    </div>
  );
}

import { useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { AnimatePresence, motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  useListDials, getListDialsQueryKey, getListTagsQueryKey, useGetLibraryFacets, useGetLibrarySummary, useListActivity, useListTags, useRenameTag,
  useBulkDialAction, DialSort, type Dial, type FacetCount, type ListDialsParams, type HealthStatusValue,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { EmptyState, ErrorState, Favicon, HealthBadge, PageHeader, Pill, StatCard, Thumb, TileSkeletons, RowSkeletons } from "@/components/common";
import { CollectionPickDialog, DialDrawer, MoveDialog } from "@/components/dial-dialogs";
import { HEALTH_META, ago, errMessage, invalidateLibrary, useDebounced, useOpenDial } from "@/lib/cove";
import { cn } from "@/lib/utils";
import { deleteWithUndo, usePendingDeletes } from "@/lib/undo";

type View = "grid" | "list" | "table" | "gallery";
type Filters = { tags: string[]; category?: string; contentType?: string; domain?: string; health?: string; groupId?: string; collectionId?: string };
const SORT_LABEL: Record<string, string> = { manual: "Your order", recent: "Newest", oldest: "Oldest", title: "A to Z", most_visited: "Most visited", last_visited: "Recently opened", least_recent_visit: "Longest unopened" };
const ACTIVITY_ICON: Record<string, string> = { added: "lucide:plus", visited: "lucide:mouse-pointer-click", updated: "lucide:pencil", deleted: "lucide:trash-2", imported: "lucide:arrow-down-to-line", restored: "lucide:history", health: "lucide:heart-pulse", collection: "lucide:layers", enriched: "lucide:sparkles" };

function FacetSection({ title, items, active, onPick, max = 8, labelFor }: { title: string; items: FacetCount[] | undefined; active: (v: string) => boolean; onPick: (v: string) => void; max?: number; labelFor?: (f: FacetCount) => string }) {
  const [more, setMore] = useState(false);
  if (!items?.length) return null;
  const shown = more ? items : items.slice(0, max);
  return (
    <div className="mb-5">
      <div className="eyebrow mb-2 px-2">{title}</div>
      <div className="space-y-0.5">
        {shown.map((f) => (
          <button key={f.value} onClick={() => onPick(f.value)} className={cn("flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors", active(f.value) ? "bg-primary/12 font-medium text-primary" : "text-foreground/80 hover:bg-muted")} data-testid={`facet-${title.toLowerCase()}-${f.value}`}>
            <span className="truncate">{labelFor ? labelFor(f) : f.label ?? f.value}</span>
            <span className="ml-2 font-mono text-[10px] opacity-60">{f.count}</span>
          </button>
        ))}
      </div>
      {items.length > max && <button onClick={() => setMore((m) => !m)} className="mt-1 px-2 text-xs text-primary" data-testid={`button-more-${title.toLowerCase()}`}>{more ? "Show less" : `Show all ${items.length}`}</button>}
    </div>
  );
}

function TagsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const { data: tags } = useListTags({ query: { enabled: open, queryKey: getListTagsQueryKey() } });
  const rename = useRenameTag();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const merging = !!tags?.some((t) => t.value === to.trim() && to.trim() !== from);
  const go = () => rename.mutate({ data: { from, to: to.trim() } }, {
    onSuccess: (r) => { toast.success(merging ? `Merged into “${to.trim()}”` : "Tag renamed", { description: `${r.affected} links updated` }); invalidateLibrary(qc); setFrom(""); setTo(""); },
    onError: (e) => toast.error(errMessage(e)),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-lg rounded-3xl">
        <DialogHeader>
          <DialogTitle className="font-display">Tidy your tags</DialogTitle>
          <DialogDescription>Rename a tag everywhere. Rename it to an existing tag to merge the two.</DialogDescription>
        </DialogHeader>
        <div className="scroll-thin flex max-h-52 flex-wrap gap-1.5 overflow-y-auto">
          {tags?.map((t) => (
            <button key={t.value} onClick={() => { setFrom(t.value); setTo(t.value); }} className={cn("rounded-full border px-2.5 py-1 text-xs transition", from === t.value ? "border-primary bg-primary/10 text-primary" : "hover:border-primary/40")} data-testid={`tag-pick-${t.value}`}>
              {t.value} <span className="opacity-50">{t.count}</span>
            </button>
          ))}
          {tags?.length === 0 && <p className="text-sm text-muted-foreground">No tags yet.</p>}
        </div>
        {from && (
          <div className="flex items-center gap-2">
            <Pill className="shrink-0">{from}</Pill>
            <Icon icon="lucide:arrow-right" className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Input value={to} onChange={(e) => setTo(e.target.value)} data-testid="input-tag-to" />
          </div>
        )}
        <DialogFooter>
          {merging && <span className="mr-auto text-xs text-dawn">This will merge two tags.</span>}
          <Button onClick={go} disabled={!from || !to.trim() || to.trim() === from || rename.isPending} data-testid="button-rename-tag">{merging ? "Merge" : "Rename"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TagInputDialog({ title, open, onOpenChange, onSubmit }: { title: string; open: boolean; onOpenChange: (o: boolean) => void; onSubmit: (tags: string[]) => void }) {
  const [v, setV] = useState("");
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setV(""); }}>
      <DialogContent className="glass-strong max-w-sm rounded-3xl">
        <DialogHeader><DialogTitle className="font-display">{title}</DialogTitle></DialogHeader>
        <Input autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder="design, later, research" data-testid="input-bulk-tags" />
        <DialogFooter><Button onClick={() => { onSubmit(v.split(",").map((s) => s.trim()).filter(Boolean)); setV(""); }} disabled={!v.trim()} data-testid="button-bulk-tags-submit">Apply</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function LibraryPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  // The server now ranks with the same engine as Spotlight (word starts, initials, typos), so a short pause is enough.
  const dq = useDebounced(q, 150);
  const [f, setF] = useState<Filters>({ tags: [] });
  const [sort, setSort] = useState<DialSort>("recent");
  const [view, setView] = useState<View>(() => (localStorage.getItem("cove.libraryView") as View) || "grid");
  const [limit, setLimit] = useState(60);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState<string | null>(null);
  const [moveIds, setMoveIds] = useState<string[] | null>(null);
  const [col, setCol] = useState<{ ids: string[]; remove?: boolean } | null>(null);
  const [tagDlg, setTagDlg] = useState<"add" | "remove" | null>(null);
  const [tagsOpen, setTagsOpen] = useState(false);
  const deleting = usePendingDeletes();
  const [showFacets, setShowFacets] = useState(false);

  const params: ListDialsParams = useMemo(() => ({
    q: dq || undefined, tags: f.tags.length ? f.tags.join(",") : undefined, category: f.category, contentType: f.contentType,
    domain: f.domain, health: f.health as HealthStatusValue | undefined, groupId: f.groupId, collectionId: f.collectionId, sort, limit,
  }), [dq, f, sort, limit]);
  const dialsQ = useListDials(params, { query: { queryKey: getListDialsQueryKey(params), placeholderData: (p) => p } });
  const facets = useGetLibraryFacets();
  const summary = useGetLibrarySummary();
  const activity = useListActivity({ limit: 12 });
  const bulk = useBulkDialAction();
  const openDial = useOpenDial();

  const dials = (dialsQ.data?.items ?? []).filter((d) => !deleting.has(d.id));
  const total = dialsQ.data?.total ?? 0;
  const toggleTag = (t: string) => setF((x) => ({ ...x, tags: x.tags.includes(t) ? x.tags.filter((y) => y !== t) : [...x.tags, t] }));
  const pick = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((x) => ({ ...x, [k]: x[k] === v ? undefined : v }));
  const chips: { label: string; clear: () => void }[] = [
    ...f.tags.map((t) => ({ label: `#${t}`, clear: () => toggleTag(t) })),
    ...(["category", "contentType", "domain", "health"] as const).filter((k) => f[k]).map((k) => ({ label: k === "health" ? HEALTH_META[f[k]!]?.label ?? f[k]! : f[k]!, clear: () => pick(k, undefined) })),
    ...(f.groupId ? [{ label: facets.data?.groups.find((g) => g.value === String(f.groupId))?.label ?? "Group", clear: () => pick("groupId", undefined) }] : []),
    ...(f.collectionId ? [{ label: facets.data?.collections.find((g) => g.value === String(f.collectionId))?.label ?? "Collection", clear: () => pick("collectionId", undefined) }] : []),
  ];
  const toggleSel = (id: string) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const ids = [...sel];
  const run = (action: "recheck_health" | "re_enrich" | "delete" | "add_tags" | "remove_tags" | "pin", tags?: string[]) =>
    bulk.mutate({ data: { ids, action, tags } }, {
      onSuccess: (r) => {
        const msg = { recheck_health: "Rechecking", re_enrich: "Re-reading", delete: "Deleted", add_tags: "Tagged", remove_tags: "Untagged", pin: "Pinned" }[action];
        toast.success(`${msg} ${r.affected} link${r.affected === 1 ? "" : "s"}`, { description: r.jobId ? "Running in the background" : undefined });
        invalidateLibrary(qc); setSel(new Set()); setTagDlg(null);
      },
      onError: (e) => toast.error(errMessage(e)),
    });
  const setViewP = (v: string) => { if (!v) return; setView(v as View); localStorage.setItem("cove.libraryView", v); };

  const s = summary.data;
  const facetPanel = (
    <div>
      <FacetSection title="Kinds" items={facets.data?.contentTypes} active={(v) => f.contentType === v} onPick={(v) => pick("contentType", v)} />
      <FacetSection title="Categories" items={facets.data?.categories} active={(v) => f.category === v} onPick={(v) => pick("category", v)} />
      <FacetSection title="Tags" items={facets.data?.tags} active={(v) => f.tags.includes(v)} onPick={toggleTag} max={10} />
      <FacetSection title="Health" items={facets.data?.health} active={(v) => f.health === v} onPick={(v) => pick("health", v)} labelFor={(x) => HEALTH_META[x.value]?.label ?? x.value} />
      <FacetSection title="Groups" items={facets.data?.groups} active={(v) => String(f.groupId) === v} onPick={(v) => pick("groupId", v)} />
      <FacetSection title="Collections" items={facets.data?.collections} active={(v) => String(f.collectionId) === v} onPick={(v) => pick("collectionId", v)} />
      <FacetSection title="Sites" items={facets.data?.domains} active={(v) => f.domain === v} onPick={(v) => pick("domain", v)} />
      {facets.isLoading && <RowSkeletons n={5} />}
    </div>
  );

  return (
    <div>
      <PageHeader
        eyebrow="Everything you've kept"
        title={<>The <span className="font-serif-i font-normal text-primary">library</span></>}
        sub="Every link in one calm place. Cove tags, sorts and checks them as they arrive."
        actions={<Button variant="outline" className="glass" onClick={() => setTagsOpen(true)} data-testid="button-manage-tags"><Icon icon="lucide:tags" />Tidy tags</Button>}
      />

      <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        {s ? (<>
          <StatCard label="Links" value={s.totalDials} icon="lucide:link" />
          <StatCard label="Added this week" value={s.addedThisWeek} icon="lucide:sparkle" tone="text-dawn" />
          <StatCard label="Opens this week" value={s.visitsThisWeek} icon="lucide:mouse-pointer-click" tone="text-primary" />
          <StatCard label="Tags" value={s.totalTags} icon="lucide:tags" />
          <StatCard label="Need attention" value={s.healthIssues} icon="lucide:heart-pulse" tone={s.healthIssues ? "text-destructive" : "text-kelp"} />
          <StatCard label="Being read" value={s.pendingEnrichment} icon="lucide:loader" />
        </>) : Array.from({ length: 6 }).map((_, i) => <div key={i} className="shimmer h-[86px] rounded-2xl bg-muted" />)}
      </div>

      <div className="flex gap-8">
        <aside className="scroll-thin sticky top-6 hidden max-h-[calc(100dvh-3rem)] w-56 shrink-0 overflow-y-auto pr-1 lg:block">{facetPanel}</aside>
        <div className="min-w-0 flex-1">
          <div className="glass sticky top-2 z-10 mb-4 flex flex-wrap items-center gap-2 rounded-2xl p-2 lg:top-4">
            <div className="flex min-w-[200px] flex-1 items-center gap-2 px-2">
              <Icon icon="lucide:search" className="h-4 w-4 text-muted-foreground" />
              <input id="page-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles, sites, notes, tags (try tag:design or site:github.com)" className="w-full bg-transparent py-1.5 text-sm outline-none" data-testid="input-library-search" />
            </div>
            <Button variant="ghost" size="sm" className="lg:hidden" onClick={() => setShowFacets((x) => !x)} data-testid="button-toggle-facets"><Icon icon="lucide:sliders-horizontal" />Filters</Button>
            <Select value={sort} onValueChange={(v) => setSort(v as DialSort)}>
              <SelectTrigger className="h-8 w-44 border-0 bg-muted/60" aria-label="Sort by" data-testid="select-sort"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.values(DialSort).map((v) => <SelectItem key={v} value={v}>{SORT_LABEL[v]}</SelectItem>)}</SelectContent>
            </Select>
            <ToggleGroup type="single" value={view} onValueChange={setViewP} aria-label="View" className="rounded-lg bg-muted/60 p-0.5">
              {([["grid", "lucide:layout-grid"], ["gallery", "lucide:gallery-horizontal-end"], ["list", "lucide:list"], ["table", "lucide:table-2"]] as const).map(([v, i]) => (
                <ToggleGroupItem key={v} value={v} size="sm" className="h-7 w-8 data-[state=on]:bg-card data-[state=on]:shadow-sm" aria-label={`${v[0].toUpperCase()}${v.slice(1)} view`} data-testid={`view-${v}`}><Icon icon={i} className="h-4 w-4" /></ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          {showFacets && <div className="glass mb-4 rounded-2xl p-3 lg:hidden">{facetPanel}</div>}

          <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span data-testid="text-library-total">{total} link{total === 1 ? "" : "s"}</span>
            {chips.map((c) => (
              <button key={c.label} onClick={c.clear} className="inline-flex items-center gap-1 rounded-full bg-primary/12 px-2.5 py-0.5 text-xs font-medium text-primary" data-testid={`chip-${c.label}`}>{c.label}<Icon icon="lucide:x" className="h-3 w-3" /></button>
            ))}
            {chips.length > 0 && <button onClick={() => setF({ tags: [] })} className="text-xs underline-offset-2 hover:underline" data-testid="button-clear-filters">Clear all</button>}
            {dials.length > 0 && (
              <button onClick={() => setSel(sel.size === dials.length ? new Set() : new Set(dials.map((d) => d.id)))} className="ml-auto text-xs hover:text-foreground" data-testid="button-select-all">
                {sel.size === dials.length ? "Select none" : "Select all shown"}
              </button>
            )}
          </div>

          {dialsQ.isError ? <ErrorState onRetry={() => dialsQ.refetch()} /> : dialsQ.isLoading ? (
            <div className="dial-grid" style={{ ["--cols" as string]: 4 }}><TileSkeletons n={8} /></div>
          ) : dials.length === 0 ? (
            <EmptyState icon="lucide:search-x" title={chips.length || dq ? "Nothing matches that" : "Your library is empty"} body={chips.length || dq ? "Loosen a filter or try different words." : "Save a link from Home, or bring in a Speed Dial 2 export."} />
          ) : (
            <LibraryView view={view} dials={dials} sel={sel} onToggle={toggleSel} onOpen={openDial} onDetail={setDrawer} />
          )}
          {dials.length < total && (
            <div className="mt-8 text-center"><Button variant="outline" className="glass" onClick={() => setLimit((l) => Math.min(l + 60, 500))} disabled={dialsQ.isFetching} data-testid="button-load-more">Show more</Button></div>
          )}
        </div>

        <aside className="hidden w-64 shrink-0 2xl:block">
          <div className="eyebrow mb-3">Lately</div>
          <div className="relative space-y-3 border-l border-border pl-4">
            {activity.data?.map((a) => (
              <div key={a.id} className="relative text-[13px]" data-testid={`activity-${a.id}`}>
                <span className="absolute -left-[25px] top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-card ring-1 ring-border"><Icon icon={ACTIVITY_ICON[a.kind] ?? "lucide:dot"} className="h-2.5 w-2.5 text-primary" /></span>
                <button onClick={() => a.dialId && setDrawer(a.dialId)} className="text-left leading-snug hover:text-primary">{a.message}</button>
                <div className="text-[11px] text-muted-foreground">{ago(a.createdAt)}</div>
              </div>
            ))}
            {activity.isLoading && <RowSkeletons n={4} />}
            {activity.data?.length === 0 && <p className="text-xs text-muted-foreground">Quiet waters so far.</p>}
          </div>
          {s && s.topDomains.length > 0 && (<>
            <div className="eyebrow mb-3 mt-8">Most saved sites</div>
            <div className="space-y-1.5">
              {s.topDomains.slice(0, 6).map((d) => (
                <button key={d.value} onClick={() => pick("domain", d.value)} className="flex w-full items-center gap-2 text-left text-[13px] hover:text-primary">
                  <span className="truncate">{d.value}</span>
                  <span className="ml-auto h-1 rounded-full bg-primary/50" style={{ width: `${Math.max(8, (d.count / s.topDomains[0].count) * 60)}px` }} />
                </button>
              ))}
            </div>
          </>)}
        </aside>
      </div>

      <AnimatePresence>
        {sel.size > 0 && (
          <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} className="glass-strong fixed bottom-6 left-1/2 z-40 flex max-w-[95vw] -translate-x-1/2 flex-wrap items-center gap-1 rounded-2xl p-1.5 lg:ml-[122px]">
            <span className="px-3 text-sm font-medium">{sel.size} selected</span>
            <Button size="sm" variant="ghost" onClick={() => setTagDlg("add")} data-testid="button-bulk-add-tags"><Icon icon="lucide:tag" />Tag</Button>
            <Button size="sm" variant="ghost" onClick={() => setTagDlg("remove")} data-testid="button-bulk-remove-tags"><Icon icon="lucide:tag" className="opacity-50" />Untag</Button>
            <Button size="sm" variant="ghost" onClick={() => setMoveIds(ids)} data-testid="button-bulk-move"><Icon icon="lucide:folder-input" />Move</Button>
            <Button size="sm" variant="ghost" onClick={() => setCol({ ids })} data-testid="button-bulk-collection"><Icon icon="lucide:layers" />Collect</Button>
            <Button size="sm" variant="ghost" onClick={() => setCol({ ids, remove: true })} data-testid="button-bulk-uncollect"><Icon icon="lucide:layers" className="opacity-50" /></Button>
            <Button size="sm" variant="ghost" onClick={() => run("pin")} data-testid="button-bulk-pin"><Icon icon="lucide:pin" /></Button>
            <Button size="sm" variant="ghost" onClick={() => run("recheck_health")} data-testid="button-bulk-recheck"><Icon icon="lucide:heart-pulse" />Recheck</Button>
            <Button size="sm" variant="ghost" onClick={() => run("re_enrich")} data-testid="button-bulk-reenrich"><Icon icon="lucide:sparkles" />Re-read</Button>
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { deleteWithUndo(qc, ids, `Deleted ${ids.length} link${ids.length === 1 ? "" : "s"}`); setSel(new Set()); }} data-testid="button-bulk-delete"><Icon icon="lucide:trash-2" /></Button>
            <Button size="sm" variant="ghost" onClick={() => setSel(new Set())} data-testid="button-bulk-clear"><Icon icon="lucide:x" /></Button>
          </motion.div>
        )}
      </AnimatePresence>

      <DialDrawer id={drawer} onOpenChange={(o) => !o && setDrawer(null)} />
      {moveIds && <MoveDialog ids={moveIds} open onOpenChange={(o) => !o && setMoveIds(null)} onDone={() => setSel(new Set())} />}
      {col && <CollectionPickDialog ids={col.ids} remove={col.remove} open onOpenChange={(o) => !o && setCol(null)} onDone={() => setSel(new Set())} />}
      <TagInputDialog title={tagDlg === "remove" ? "Remove tags" : "Add tags"} open={!!tagDlg} onOpenChange={(o) => !o && setTagDlg(null)} onSubmit={(t) => run(tagDlg === "remove" ? "remove_tags" : "add_tags", t)} />
      <TagsDialog open={tagsOpen} onOpenChange={setTagsOpen} />
    </div>
  );
}

function LibraryView({ view, dials, sel, onToggle, onOpen, onDetail }: { view: View; dials: Dial[]; sel: Set<string>; onToggle: (id: string) => void; onOpen: (d: Dial) => void; onDetail: (id: string) => void }) {
  const check = (d: Dial, cls?: string) => (
    <Checkbox checked={sel.has(d.id)} onCheckedChange={() => onToggle(d.id)} onClick={(e) => e.stopPropagation()} className={cn("bg-card/80", cls)} aria-label={`Select ${d.title}`} data-testid={`check-dial-${d.id}`} />
  );
  if (view === "table") {
    return (
      <div className="glass overflow-x-auto rounded-2xl">
        <table className="w-full text-[13px]">
          <thead><tr className="border-b text-left"><th className="w-8 p-3" />{["Title", "Site", "Kind", "Tags", "Health", "Visits", "Saved"].map((h) => <th key={h} className="eyebrow p-3 font-normal">{h}</th>)}</tr></thead>
          <tbody>
            {dials.map((d) => (
              <tr key={d.id} onClick={() => onDetail(d.id)} className="cursor-pointer border-b border-border/50 transition-colors last:border-0 hover:bg-primary/5" data-testid={`row-dial-${d.id}`}>
                <td className="p-3">{check(d)}</td>
                <td className="max-w-[280px] p-3"><div className="flex items-center gap-2"><Favicon url={d.faviconUrl} domain={d.domain} /><span className="truncate font-medium">{d.title}</span></div></td>
                <td className="p-3 text-muted-foreground">{d.domain}</td>
                <td className="p-3">{d.contentType && <Pill>{d.contentType}</Pill>}</td>
                <td className="max-w-[180px] truncate p-3 text-muted-foreground">{d.tags.join(", ")}</td>
                <td className="p-3"><HealthBadge status={d.healthStatus} /></td>
                <td className="p-3 font-mono text-xs">{d.visitCount}</td>
                <td className="whitespace-nowrap p-3 text-xs text-muted-foreground">{ago(d.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (view === "list") {
    return (
      <div className="space-y-2">
        {dials.map((d, i) => (
          <motion.div key={d.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i * 0.015, 0.3) } }} className="glass group flex items-center gap-4 rounded-2xl p-3 transition hover:shadow-md" data-testid={`row-dial-${d.id}`}>
            {check(d)}
            <button onClick={() => onOpen(d)} className="shrink-0"><Thumb thumbnailUrl={d.thumbnailUrl} faviconUrl={d.faviconUrl} title={d.title} domain={d.domain} contentType={d.contentType} source={d.thumbnailSource} siteColor={d.siteColor} siteDark={d.siteDark} url={d.url} siteLayout={d.siteLayout} className="h-14 w-24 rounded-xl" /></button>
            <button onClick={() => onDetail(d.id)} className="min-w-0 flex-1 text-left">
              <div className="truncate font-medium">{d.title}</div>
              <div className="truncate text-xs text-muted-foreground">{d.description ?? d.domain}</div>
              <div className="mt-1 flex flex-wrap gap-1">{d.contentType && <Pill>{d.contentType}</Pill>}{d.tags.slice(0, 4).map((t) => <Pill key={t} className="bg-transparent ring-1 ring-border">#{t}</Pill>)}</div>
            </button>
            <div className="hidden text-right text-xs text-muted-foreground md:block"><HealthBadge status={d.healthStatus} /><div className="mt-1">{d.visitCount} visits</div></div>
          </motion.div>
        ))}
      </div>
    );
  }
  const gallery = view === "gallery";
  return (
    <div className={gallery ? "columns-1 gap-5 sm:columns-2 xl:columns-3" : "dial-grid"} style={gallery ? undefined : { ["--cols" as string]: 4 }}>
      {dials.map((d, i) => (
        <motion.div key={d.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i * 0.02, 0.4) } }} className={cn("group relative", gallery && "mb-5 break-inside-avoid")}>
          <div className="pointer-events-none absolute left-2 top-2 z-10 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 data-[on=true]:pointer-events-auto data-[on=true]:opacity-100" data-on={sel.has(d.id)}>{check(d)}</div>
          <button onClick={() => onOpen(d)} className="block w-full overflow-hidden rounded-2xl bg-card text-left shadow-sm ring-1 ring-border/60 transition duration-300 hover:-translate-y-1 hover:shadow-lg" aria-label={`Open ${d.title}`} data-testid={`card-dial-${d.id}`}>
            <Thumb thumbnailUrl={d.thumbnailUrl} faviconUrl={d.faviconUrl} title={d.title} domain={d.domain} contentType={d.contentType} source={d.thumbnailSource} siteColor={d.siteColor} siteDark={d.siteDark} url={d.url} siteLayout={d.siteLayout} pending={d.enrichmentStatus === "pending"} className={gallery ? "aspect-[4/3] w-full" : "aspect-[16/10] w-full"} />
            {gallery && (
              <div className="p-4">
                <div className="font-display font-semibold leading-snug">{d.title}</div>
                {d.description && <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{d.description}</p>}
                <div className="mt-3 flex flex-wrap gap-1">{d.category && <Pill className="bg-primary/10 text-primary">{d.category}</Pill>}{d.tags.slice(0, 3).map((t) => <Pill key={t}>#{t}</Pill>)}</div>
              </div>
            )}
          </button>
          {!gallery && (
            <div className="mt-2 flex items-center gap-1.5 px-1">
              <Favicon url={d.faviconUrl} domain={d.domain} className="h-3.5 w-3.5" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{d.title}</span>
              {d.contentType && <Pill className="shrink-0">{d.contentType}</Pill>}
              <button onClick={() => onDetail(d.id)} className="rounded p-0.5 text-muted-foreground opacity-0 transition hover:text-foreground group-hover:opacity-100" aria-label={`Edit ${d.title}`} data-testid={`button-detail-${d.id}`}><Icon icon="lucide:pencil" className="h-3.5 w-3.5" /></button>
            </div>
          )}
          {gallery && <button onClick={() => onDetail(d.id)} className="absolute right-2 top-2 rounded-full bg-black/40 p-1.5 text-white opacity-0 backdrop-blur transition group-hover:opacity-100" aria-label={`Edit ${d.title}`} data-testid={`button-detail-${d.id}`}><Icon icon="lucide:pencil" className="h-3.5 w-3.5" /></button>}
        </motion.div>
      ))}
    </div>
  );
}

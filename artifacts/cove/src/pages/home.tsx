import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { AnimatePresence, motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  DndContext, PointerSensor, KeyboardSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, horizontalListSortingStrategy, rectSortingStrategy, useSortable, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  useListGroups, getListGroupsQueryKey, useListDials, getListDialsQueryKey, useReorderGroups, useReorderDials,
  useDeleteGroup, useDeleteDial, useUpdateDial, useRefreshDial, useBulkDialAction, type Dial, type Group,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Confirm, EmptyState, ErrorState, TileSkeletons, Thumb, Favicon } from "@/components/common";
import { AddDialDialog, CollectionPickDialog, DialDrawer, MoveDialog } from "@/components/dial-dialogs";
import { GroupDialog, PasswordDialog, ShareDialog, UnlockPanel } from "@/components/group-dialogs";
import { useAppearance } from "@/lib/appearance";
import { SORT_TO_DIAL, copyText, errMessage, getUnlockToken, invalidateLibrary, useHiddenGroups, useOpenDial } from "@/lib/cove";
import { cn } from "@/lib/utils";

const ACTIVE_KEY = "cove.activeGroup";
const TILE_MAX: Record<string, string> = { sm: "max-w-[980px]", md: "max-w-[1200px]", lg: "max-w-[1440px]" };

function GroupTab({ g, active, onSelect, onMenu }: { g: Group; active: boolean; onSelect: () => void; onMenu: (a: string) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: `g-${g.id}` });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("relative", isDragging && "z-10 opacity-80")}>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <button
            {...attributes}
            {...listeners}
            onClick={onSelect}
            className={cn("relative flex items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors", active ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
            data-testid={`tab-group-${g.id}`}
          >
            {active && <motion.span layoutId="group-pill" className="absolute inset-0 rounded-full bg-card shadow-md ring-1 ring-border/70" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
            <span className="relative flex h-5 w-5 items-center justify-center rounded-md text-white" style={{ background: g.color ?? "hsl(var(--primary))" }}>
              <Icon icon={g.icon ?? "lucide:anchor"} className="h-3 w-3" />
            </span>
            <span className="relative">{g.name}</span>
            {g.isLocked && <Icon icon="lucide:lock" className="relative h-3 w-3 opacity-60" />}
            {g.shareEnabled && <Icon icon="lucide:globe" className="relative h-3 w-3 text-primary opacity-80" />}
            <span className="relative font-mono text-[10px] opacity-50">{g.dialCount}</span>
          </button>
        </ContextMenuTrigger>
        <GroupMenuItems onMenu={onMenu} g={g} kind="context" />
      </ContextMenu>
    </div>
  );
}

function GroupMenuItems({ g, onMenu, kind }: { g: Group; onMenu: (a: string) => void; kind: "context" | "dropdown" }) {
  const Item = kind === "context" ? ContextMenuItem : DropdownMenuItem;
  const Sep = kind === "context" ? ContextMenuSeparator : DropdownMenuSeparator;
  const Content = kind === "context" ? ContextMenuContent : DropdownMenuContent;
  return (
    <Content className="glass-strong w-52 rounded-xl">
      <Item onClick={() => onMenu("edit")}><Icon icon="lucide:pencil" />Rename, icon & color</Item>
      <Item onClick={() => onMenu("password")}><Icon icon={g.isLocked ? "lucide:lock-open" : "lucide:lock"} />{g.isLocked ? "Password settings" : "Lock with password"}</Item>
      <Item onClick={() => onMenu("share")}><Icon icon="lucide:share-2" />Share publicly</Item>
      <Sep />
      <Item onClick={() => onMenu("delete")} className="text-destructive focus:text-destructive"><Icon icon="lucide:trash-2" />Delete group</Item>
    </Content>
  );
}

type TileProps = {
  d: Dial; idx: number; showTitles: boolean; selecting: boolean; selected: boolean; draggable: boolean;
  onOpen: (d: Dial) => void; onToggle: (id: number) => void; onAction: (a: string, d: Dial) => void;
};
function DialTile({ d, idx, showTitles, selecting, selected, draggable, onOpen, onToggle, onAction }: TileProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: d.id, disabled: !draggable });
  const pending = d.enrichmentStatus === "pending" || d.enrichmentStatus === "processing";
  return (
    <motion.div
      ref={setNodeRef}
      layout={!isDragging}
      initial={{ opacity: 0, y: 14, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { delay: Math.min(idx * 0.025, 0.4), type: "spring", stiffness: 260, damping: 26 } }}
      exit={{ opacity: 0, scale: 0.85, transition: { duration: 0.18 } }}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 30 : undefined }}
    >
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <button
            {...attributes}
            {...listeners}
            data-tile={idx}
            onClick={(e) => (selecting || e.shiftKey || e.metaKey ? onToggle(d.id) : onOpen(d))}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); onOpen(d); }
              listeners?.onKeyDown?.(e);
            }}
            className={cn(
              "group block w-full rounded-2xl text-left outline-none transition-transform duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background",
              isDragging ? "scale-105 cursor-grabbing" : "hover:-translate-y-1",
            )}
            data-testid={`tile-dial-${d.id}`}
          >
            <div className={cn("relative overflow-hidden rounded-2xl bg-card shadow-sm ring-1 ring-border/60 transition-shadow duration-300 group-hover:shadow-lg", selected && "ring-2 ring-primary", isDragging && "shadow-xl")}>
              <Thumb thumbnailUrl={d.thumbnailUrl} faviconUrl={d.faviconUrl} title={d.title} domain={d.domain} pending={pending} className="aspect-[16/10] w-full transition-transform duration-500 group-hover:scale-[1.03]" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/35 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
              <div className="absolute left-2 top-2 flex gap-1">
                {d.pinned && <span className="pop-in flex h-6 w-6 items-center justify-center rounded-full bg-dawn text-white shadow"><Icon icon="lucide:pin" className="h-3 w-3" /></span>}
                {d.healthStatus === "broken" && <span className="flex h-6 w-6 items-center justify-center rounded-full bg-destructive text-white shadow"><Icon icon="lucide:unlink" className="h-3 w-3" /></span>}
              </div>
              {(selecting || selected) && (
                <span className={cn("absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white shadow transition", selected ? "bg-primary text-primary-foreground" : "bg-black/20")}>
                  {selected && <Icon icon="lucide:check" className="pop-in h-3.5 w-3.5" />}
                </span>
              )}
              {d.visitCount > 0 && (
                <span className="absolute bottom-2 right-2 rounded-full bg-black/40 px-2 py-0.5 font-mono text-[10px] text-white opacity-0 backdrop-blur transition-opacity group-hover:opacity-100">{d.visitCount} visits</span>
              )}
            </div>
            {showTitles && (
              <div className="mt-2 flex items-center gap-1.5 px-1">
                <Favicon url={d.faviconUrl} domain={d.domain} className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate text-[13px] font-medium">{d.title}</span>
              </div>
            )}
          </button>
        </ContextMenuTrigger>
        <ContextMenuContent className="glass-strong w-52 rounded-xl">
          <ContextMenuItem onClick={() => onOpen(d)}><Icon icon="lucide:arrow-up-right" />Open</ContextMenuItem>
          <ContextMenuItem onClick={() => onAction("edit", d)}><Icon icon="lucide:pencil" />Edit details</ContextMenuItem>
          <ContextMenuItem onClick={() => onAction("refresh", d)}><Icon icon="lucide:refresh-cw" />Refresh picture</ContextMenuItem>
          <ContextMenuItem onClick={() => onAction("move", d)}><Icon icon="lucide:folder-input" />Move to group</ContextMenuItem>
          <ContextMenuItem onClick={() => onAction("collection", d)}><Icon icon="lucide:layers" />Add to collection</ContextMenuItem>
          <ContextMenuItem onClick={() => onAction("pin", d)}><Icon icon={d.pinned ? "lucide:pin-off" : "lucide:pin"} />{d.pinned ? "Unpin" : "Pin"}</ContextMenuItem>
          <ContextMenuItem onClick={() => onAction("copy", d)}><Icon icon="lucide:link" />Copy link</ContextMenuItem>
          <ContextMenuItem onClick={() => onAction("select", d)}><Icon icon="lucide:square-check" />Select</ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onClick={() => onAction("delete", d)} className="text-destructive focus:text-destructive"><Icon icon="lucide:trash-2" />Delete</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    </motion.div>
  );
}

export default function HomePage() {
  const qc = useQueryClient();
  const { settings } = useAppearance();
  const { hidden } = useHiddenGroups();
  const groupsQ = useListGroups();
  const visibleGroups = useMemo(() => (groupsQ.data ?? []).filter((g) => !hidden.includes(g.id)), [groupsQ.data, hidden]);
  const [activeId, setActiveId] = useState<number | null>(() => Number(localStorage.getItem(ACTIVE_KEY)) || null);
  const active = visibleGroups.find((g) => g.id === activeId) ?? visibleGroups[0] ?? null;
  const [unlockTick, setUnlockTick] = useState(0);
  const token = active ? getUnlockToken(active.id) : undefined;
  void unlockTick;
  const needsUnlock = !!active?.isLocked && !token;

  const sortMode = settings?.sortMode ?? "manual";
  const params = active ? { groupId: active.id, sort: SORT_TO_DIAL[sortMode], limit: 500, ...(token ? { unlockToken: token } : {}) } : undefined;
  const dialsQ = useListDials(params, {
    query: {
      enabled: !!active && !needsUnlock,
      queryKey: getListDialsQueryKey(params),
      refetchInterval: (q) => ((q.state.data?.items ?? []).some((d) => d.enrichmentStatus === "pending" || d.enrichmentStatus === "processing") ? 4000 : false),
    },
  });

  const [order, setOrder] = useState<number[]>([]);
  const items = dialsQ.data?.items;
  useEffect(() => { setOrder((items ?? []).map((d) => d.id)); }, [items]);
  const byId = useMemo(() => new Map((items ?? []).map((d) => [d.id, d])), [items]);
  const [filter, setFilter] = useState("");
  const dials = order.map((id) => byId.get(id)).filter((d): d is Dial => !!d).filter((d) => !filter || `${d.title} ${d.domain}`.toLowerCase().includes(filter.toLowerCase()));

  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [addOpen, setAddOpen] = useState(false);
  const [groupDlg, setGroupDlg] = useState<{ open: boolean; group: Group | null }>({ open: false, group: null });
  const [pwGroup, setPwGroup] = useState<Group | null>(null);
  const [shareGroup, setShareGroup] = useState<Group | null>(null);
  const [delGroup, setDelGroup] = useState<Group | null>(null);
  const [drawerId, setDrawerId] = useState<number | null>(null);
  const [moveIds, setMoveIds] = useState<number[] | null>(null);
  const [colIds, setColIds] = useState<number[] | null>(null);
  const [bulkDelete, setBulkDelete] = useState(false);

  const reorderGroups = useReorderGroups();
  const reorderDials = useReorderDials();
  const deleteGroup = useDeleteGroup();
  const deleteDial = useDeleteDial();
  const updateDial = useUpdateDial();
  const refreshDial = useRefreshDial();
  const bulk = useBulkDialAction();
  const openDial = useOpenDial();
  const gridRef = useRef<HTMLDivElement>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const selectGroup = (id: number) => { setActiveId(id); localStorage.setItem(ACTIVE_KEY, String(id)); setSelected(new Set()); setFilter(""); };
  const toggleSel = (id: number) => { setSelecting(true); setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; }); };
  const clearSel = () => { setSelecting(false); setSelected(new Set()); };

  const onGroupDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id || !groupsQ.data) return;
    const ids = groupsQ.data.map((g) => `g-${g.id}`);
    const next = arrayMove(groupsQ.data, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id)));
    qc.setQueryData(getListGroupsQueryKey(), next);
    reorderGroups.mutate({ data: { ids: next.map((g) => g.id) } }, { onError: () => { toast.error("Couldn't save group order"); qc.invalidateQueries({ queryKey: getListGroupsQueryKey() }); } });
  };
  const onDialDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const next = arrayMove(order, order.indexOf(Number(e.active.id)), order.indexOf(Number(e.over.id)));
    setOrder(next);
    reorderDials.mutate({ data: { groupId: active?.id ?? null, ids: next } }, { onError: () => toast.error("Couldn't save the new order") });
  };

  const groupMenu = (g: Group) => (a: string) => {
    if (a === "edit") setGroupDlg({ open: true, group: g });
    if (a === "password") setPwGroup(g);
    if (a === "share") setShareGroup(g);
    if (a === "delete") setDelGroup(g);
  };

  const tileAction = (a: string, d: Dial) => {
    if (a === "edit") setDrawerId(d.id);
    if (a === "move") setMoveIds([d.id]);
    if (a === "collection") setColIds([d.id]);
    if (a === "select") toggleSel(d.id);
    if (a === "copy") { copyText(d.url); toast.success("Link copied"); }
    if (a === "refresh") refreshDial.mutate({ id: d.id }, { onSuccess: () => { toast.success("Fetching a fresh picture"); invalidateLibrary(qc); } });
    if (a === "pin") updateDial.mutate({ id: d.id, data: { pinned: !d.pinned } }, { onSuccess: (x) => { toast.success(x.pinned ? "Pinned to the top" : "Unpinned"); invalidateLibrary(qc); } });
    if (a === "delete") {
      setOrder((o) => o.filter((x) => x !== d.id));
      deleteDial.mutate({ id: d.id }, {
        onSuccess: () => { toast.success("Deleted", { description: d.title }); invalidateLibrary(qc); },
        onError: (e) => { toast.error(errMessage(e)); invalidateLibrary(qc); },
      });
    }
  };

  const runBulk = (action: "pin" | "unpin" | "refresh_thumbnail" | "delete") => {
    const ids = [...selected];
    bulk.mutate({ data: { ids, action } }, {
      onSuccess: (r) => {
        const word = { pin: "Pinned", unpin: "Unpinned", refresh_thumbnail: "Refreshing pictures for", delete: "Deleted" }[action];
        toast.success(`${word} ${r.affected} link${r.affected === 1 ? "" : "s"}`);
        invalidateLibrary(qc); clearSel();
      },
      onError: (e) => toast.error(errMessage(e)),
    });
  };

  const onGridKey = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    const idx = Number(t.dataset.tile);
    if (Number.isNaN(idx) || !gridRef.current) return;
    const cols = getComputedStyle(gridRef.current).gridTemplateColumns.split(" ").length;
    const delta = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (delta === undefined) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    (gridRef.current.querySelector(`[data-tile="${idx + delta}"]`) as HTMLElement | null)?.focus();
  };

  const draggable = sortMode === "manual" && !filter;
  const cols = settings?.columns ?? 5;

  if (groupsQ.isError) return <ErrorState onRetry={() => groupsQ.refetch()} />;

  return (
    <div className={cn("mx-auto", TILE_MAX[settings?.tileSize ?? "md"])}>
      <div className="mb-8 flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="eyebrow mb-2">{new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</div>
          <h1 className="font-display text-3xl font-semibold md:text-4xl">Your <span className="font-serif-i font-normal text-primary">cove</span></h1>
        </div>
        <div className="flex items-center gap-2">
          <div className="glass flex items-center gap-2 rounded-xl px-3 py-1.5">
            <Icon icon="lucide:filter" className="h-4 w-4 text-muted-foreground" />
            <input id="page-search" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (e.currentTarget.blur(), setFilter(""))} placeholder="Filter this group" className="w-36 bg-transparent text-sm outline-none placeholder:text-muted-foreground md:w-44" data-testid="input-filter-dials" />
            <kbd className="rounded border px-1 font-mono text-[10px] text-muted-foreground">/</kbd>
          </div>
          <Button variant="outline" onClick={() => (selecting ? clearSel() : setSelecting(true))} className="glass" data-testid="button-select-mode">
            <Icon icon={selecting ? "lucide:x" : "lucide:square-check"} />{selecting ? "Done" : "Select"}
          </Button>
          <Button onClick={() => setAddOpen(true)} disabled={!active} data-testid="button-add-dial"><Icon icon="lucide:plus" />Add</Button>
        </div>
      </div>

      {/* Groups */}
      {groupsQ.isLoading ? (
        <div className="mb-8 flex gap-2">{[0, 1, 2].map((i) => <div key={i} className="shimmer h-9 w-28 rounded-full bg-muted" />)}</div>
      ) : settings?.compactLayout && visibleGroups.length > 0 ? (
        <div className="mb-8 flex items-center gap-2">
          <Select value={active ? String(active.id) : ""} onValueChange={(v) => selectGroup(Number(v))}>
            <SelectTrigger className="glass w-64 rounded-xl" data-testid="select-group"><SelectValue /></SelectTrigger>
            <SelectContent>{visibleGroups.map((g) => <SelectItem key={g.id} value={String(g.id)}>{g.name} · {g.dialCount}</SelectItem>)}</SelectContent>
          </Select>
          {active && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" data-testid="button-group-menu"><Icon icon="lucide:ellipsis" /></Button></DropdownMenuTrigger>
              <GroupMenuItems g={active} onMenu={groupMenu(active)} kind="dropdown" />
            </DropdownMenu>
          )}
          <Button variant="ghost" size="icon" onClick={() => setGroupDlg({ open: true, group: null })} data-testid="button-new-group"><Icon icon="lucide:folder-plus" /></Button>
        </div>
      ) : (
        <div className="glass mb-8 flex items-center gap-1 overflow-x-auto rounded-full p-1.5 scroll-thin">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onGroupDragEnd}>
            <SortableContext items={visibleGroups.map((g) => `g-${g.id}`)} strategy={horizontalListSortingStrategy}>
              {visibleGroups.map((g) => <GroupTab key={g.id} g={g} active={g.id === active?.id} onSelect={() => selectGroup(g.id)} onMenu={groupMenu(g)} />)}
            </SortableContext>
          </DndContext>
          {active && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button className="ml-1 rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground" data-testid="button-group-menu"><Icon icon="lucide:ellipsis" className="h-4 w-4" /></button></DropdownMenuTrigger>
              <GroupMenuItems g={active} onMenu={groupMenu(active)} kind="dropdown" />
            </DropdownMenu>
          )}
          <button onClick={() => setGroupDlg({ open: true, group: null })} className="flex shrink-0 items-center gap-1 rounded-full px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground" data-testid="button-new-group">
            <Icon icon="lucide:plus" className="h-4 w-4" />Group
          </button>
        </div>
      )}

      {/* Bulk bar */}
      <AnimatePresence>
        {selected.size > 0 && (
          <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} className="glass-strong fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-2xl p-1.5 lg:ml-[122px]">
            <span className="px-3 text-sm font-medium" data-testid="text-selected-count">{selected.size} selected</span>
            <Button size="sm" variant="ghost" onClick={() => setMoveIds([...selected])} data-testid="button-bulk-move"><Icon icon="lucide:folder-input" />Move</Button>
            <Button size="sm" variant="ghost" onClick={() => runBulk("pin")} data-testid="button-bulk-pin"><Icon icon="lucide:pin" />Pin</Button>
            <Button size="sm" variant="ghost" onClick={() => runBulk("unpin")} data-testid="button-bulk-unpin"><Icon icon="lucide:pin-off" /></Button>
            <Button size="sm" variant="ghost" onClick={() => runBulk("refresh_thumbnail")} data-testid="button-bulk-refresh"><Icon icon="lucide:refresh-cw" />Refresh</Button>
            <Button size="sm" variant="ghost" onClick={() => setColIds([...selected])} data-testid="button-bulk-collection"><Icon icon="lucide:layers" />Collect</Button>
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setBulkDelete(true)} data-testid="button-bulk-delete"><Icon icon="lucide:trash-2" /></Button>
            <Button size="sm" variant="ghost" onClick={clearSel} data-testid="button-bulk-clear"><Icon icon="lucide:x" /></Button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Grid */}
      {!groupsQ.isLoading && visibleGroups.length === 0 ? (
        <EmptyState
          icon="lucide:anchor"
          title={groupsQ.data?.length ? "All groups are hidden on this device" : "Drop your first anchor"}
          body={groupsQ.data?.length ? "Choose which groups appear here in Settings, This device." : "Groups hold your speed dial. Start with something you open every day, like Work or Reading."}
          action={<Button onClick={() => setGroupDlg({ open: true, group: null })} data-testid="button-empty-new-group"><Icon icon="lucide:folder-plus" />Create a group</Button>}
        />
      ) : needsUnlock && active ? (
        <UnlockPanel group={active} onUnlocked={() => setUnlockTick((t) => t + 1)} />
      ) : dialsQ.isError ? (
        <ErrorState onRetry={() => dialsQ.refetch()} />
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDialDragEnd}>
          <SortableContext items={dials.map((d) => d.id)} strategy={rectSortingStrategy}>
            <div ref={gridRef} onKeyDownCapture={onGridKey} className="dial-grid" style={{ ["--cols" as string]: cols }} key={active?.id}>
              {dialsQ.isLoading || groupsQ.isLoading ? <TileSkeletons n={cols * 2} /> : (
                <AnimatePresence mode="popLayout">
                  {dials.map((d, i) => (
                    <DialTile key={d.id} d={d} idx={i} showTitles={settings?.showTitles ?? true} selecting={selecting} selected={selected.has(d.id)} draggable={draggable && !selecting} onOpen={openDial} onToggle={toggleSel} onAction={tileAction} />
                  ))}
                  {!filter && (
                    <motion.button key="add" layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={() => setAddOpen(true)} className="group flex aspect-[16/10] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border/80 text-muted-foreground transition hover:border-primary/50 hover:bg-primary/5 hover:text-primary" data-testid="button-add-tile">
                      <Icon icon="lucide:plus" className="h-6 w-6 transition-transform group-hover:rotate-90" />
                      <span className="text-xs font-medium">Save a link</span>
                    </motion.button>
                  )}
                </AnimatePresence>
              )}
            </div>
          </SortableContext>
        </DndContext>
      )}
      {!dialsQ.isLoading && active && !needsUnlock && dials.length === 0 && filter && (
        <p className="mt-8 text-center text-sm text-muted-foreground">No tiles match “{filter}”. Press Ctrl+K to search everything.</p>
      )}
      {active && !needsUnlock && dials.length > 0 && (
        <p className="mt-10 text-center text-xs text-muted-foreground/80">
          Right-click a tile for more · Arrow keys to move · Enter to open{draggable ? " · Drag to reorder" : ""}
        </p>
      )}

      <AddDialDialog open={addOpen} onOpenChange={setAddOpen} groupId={active?.id} />
      <GroupDialog open={groupDlg.open} group={groupDlg.group} onOpenChange={(o) => setGroupDlg((s) => ({ ...s, open: o }))} onCreated={(g) => selectGroup(g.id)} />
      <PasswordDialog group={pwGroup} onOpenChange={(o) => !o && setPwGroup(null)} />
      <ShareDialog group={shareGroup} onOpenChange={(o) => !o && setShareGroup(null)} />
      <DialDrawer id={drawerId} onOpenChange={(o) => !o && setDrawerId(null)} />
      {moveIds && <MoveDialog ids={moveIds} open onOpenChange={(o) => !o && setMoveIds(null)} onDone={clearSel} />}
      {colIds && <CollectionPickDialog ids={colIds} open onOpenChange={(o) => !o && setColIds(null)} onDone={clearSel} />}
      <Confirm open={bulkDelete} onOpenChange={setBulkDelete} title={`Delete ${selected.size} links?`} body="A restore point lets you bring them back later." onConfirm={() => runBulk("delete")} />
      <Confirm
        open={!!delGroup}
        onOpenChange={(o) => !o && setDelGroup(null)}
        title={`Delete “${delGroup?.name}”?`}
        body="The group and its links will be removed. You can recover them from a restore point."
        onConfirm={() => delGroup && deleteGroup.mutate({ id: delGroup.id }, { onSuccess: () => { toast.success("Group deleted"); invalidateLibrary(qc); setDelGroup(null); }, onError: (e) => toast.error(errMessage(e)) })}
      />
    </div>
  );
}

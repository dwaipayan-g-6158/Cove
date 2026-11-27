import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { AnimatePresence, motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  DndContext, PointerSensor, KeyboardSensor, closestCenter, pointerWithin, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext, arrayMove, horizontalListSortingStrategy, rectSortingStrategy, verticalListSortingStrategy, useSortable, sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  useListGroups, getListGroupsQueryKey, useListDials, getListDialsQueryKey, useReorderGroups, useReorderDials,
  useDeleteGroup, useUpdateDial, useRefreshDial, useBulkDialAction, useCreateDial, useUpdateSettings, getGetSettingsQueryKey,
  type Dial, type Group, type Settings,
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
import { deleteWithUndo, usePendingDeletes } from "@/lib/undo";
import { extractUrl, hasDroppableLink, isTypingTarget, openAllInTabs, urlFromDataTransfer } from "@/lib/links";
import { cn } from "@/lib/utils";

const ACTIVE_KEY = "cove.activeGroup";
const TILE_MAX: Record<string, string> = { sm: "max-w-[980px]", md: "max-w-[1200px]", lg: "max-w-[1440px]" };
type Density = "comfortable" | "compact" | "list";
const DENSITY: { id: Density; icon: string; label: string }[] = [
  { id: "comfortable", icon: "lucide:layout-grid", label: "Comfortable" },
  { id: "compact", icon: "lucide:grid-3x3", label: "Compact" },
  { id: "list", icon: "lucide:list", label: "List" },
];

function GroupTab({ g, active, onSelect, onMenu }: { g: Group; active: boolean; onSelect: () => void; onMenu: (a: string) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver, active: dragging } = useSortable({ id: `g-${g.id}` });
  const tileOver = isOver && typeof dragging?.id === "number";
  return (
    <div ref={setNodeRef} style={{ transform: tileOver ? undefined : CSS.Transform.toString(transform), transition }} className={cn("relative rounded-full transition", isDragging && "z-10 opacity-80", tileOver && "scale-105 ring-2 ring-primary ring-offset-2 ring-offset-background")}>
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
      <Item onClick={() => onMenu("openall")} disabled={!g.dialCount}><Icon icon="lucide:panels-top-left" />Open all {g.dialCount} in tabs</Item>
      <Sep />
      <Item onClick={() => onMenu("edit")}><Icon icon="lucide:pencil" />Rename, icon & color</Item>
      <Item onClick={() => onMenu("password")}><Icon icon={g.isLocked ? "lucide:lock-open" : "lucide:lock"} />{g.isLocked ? "Password settings" : "Lock with password"}</Item>
      <Item onClick={() => onMenu("share")}><Icon icon="lucide:share-2" />Share publicly</Item>
      <Sep />
      <Item onClick={() => onMenu("delete")} className="text-destructive focus:text-destructive"><Icon icon="lucide:trash-2" />Delete group</Item>
    </Content>
  );
}

type TileProps = {
  d: Dial; idx: number; showTitles: boolean; selecting: boolean; selected: boolean; draggable: boolean; density: Density;
  onOpen: (d: Dial) => void; onToggle: (id: number) => void; onAction: (a: string, d: Dial) => void;
};
function TileMenu({ d, onOpen, onAction }: { d: Dial; onOpen: (d: Dial) => void; onAction: (a: string, d: Dial) => void }) {
  return (
    <ContextMenuContent className="glass-strong w-52 rounded-xl">
      <ContextMenuItem onClick={() => onOpen(d)}><Icon icon="lucide:arrow-up-right" />Open</ContextMenuItem>
      <ContextMenuItem onClick={() => onAction("edit", d)}><Icon icon="lucide:pencil" />Edit details & picture</ContextMenuItem>
      <ContextMenuItem onClick={() => onAction("refresh", d)}><Icon icon="lucide:refresh-cw" />Refresh picture</ContextMenuItem>
      <ContextMenuItem onClick={() => onAction("move", d)}><Icon icon="lucide:folder-input" />Move to group</ContextMenuItem>
      <ContextMenuItem onClick={() => onAction("collection", d)}><Icon icon="lucide:layers" />Add to collection</ContextMenuItem>
      <ContextMenuItem onClick={() => onAction("pin", d)}><Icon icon={d.pinned ? "lucide:pin-off" : "lucide:pin"} />{d.pinned ? "Unpin" : "Pin"}</ContextMenuItem>
      <ContextMenuItem onClick={() => onAction("copy", d)}><Icon icon="lucide:link" />Copy link</ContextMenuItem>
      <ContextMenuItem onClick={() => onAction("select", d)}><Icon icon="lucide:square-check" />Select</ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onClick={() => onAction("delete", d)} className="text-destructive focus:text-destructive"><Icon icon="lucide:trash-2" />Delete</ContextMenuItem>
    </ContextMenuContent>
  );
}

function ListRow({ d, idx, selecting, selected, draggable, onOpen, onToggle, onAction }: TileProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: d.id, disabled: !draggable });
  const pending = d.enrichmentStatus === "pending" || d.enrichmentStatus === "processing";
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 30 : undefined }}>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <button
            {...attributes}
            {...listeners}
            data-tile={idx}
            onClick={(e) => (selecting || e.shiftKey || e.metaKey ? onToggle(d.id) : onOpen(d))}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onOpen(d); } listeners?.onKeyDown?.(e); }}
            className={cn("glass group flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left outline-none transition hover:bg-card/90 focus-visible:ring-2 focus-visible:ring-ring", selected && "ring-2 ring-primary", isDragging && "shadow-xl")}
            data-testid={`tile-dial-${d.id}`}
          >
            {idx < 9 && <kbd className="hidden w-4 shrink-0 text-center font-mono text-[10px] text-muted-foreground/70 md:block">{idx + 1}</kbd>}
            <Thumb thumbnailUrl={d.thumbnailUrl} faviconUrl={d.faviconUrl} title={d.title} domain={d.domain} pending={pending} className="h-9 w-14 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                {d.pinned && <Icon icon="lucide:pin" className="h-3 w-3 shrink-0 text-dawn" />}
                <span className="truncate text-sm font-medium">{d.title}</span>
              </div>
              <div className="truncate text-xs text-muted-foreground">{d.notes ? <span className="italic">{d.notes}</span> : d.domain}</div>
            </div>
            {d.healthStatus === "broken" && <Icon icon="lucide:unlink" className="h-4 w-4 shrink-0 text-destructive" />}
            {d.visitCount > 0 && <span className="hidden shrink-0 font-mono text-[10px] text-muted-foreground sm:block">{d.visitCount} visits</span>}
            {(selecting || selected) && (
              <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2", selected ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40")}>
                {selected && <Icon icon="lucide:check" className="h-3 w-3" />}
              </span>
            )}
          </button>
        </ContextMenuTrigger>
        <TileMenu d={d} onOpen={onOpen} onAction={onAction} />
      </ContextMenu>
    </div>
  );
}

function DialTile(props: TileProps) {
  return props.density === "list" ? <ListRow {...props} /> : <GridTile {...props} />;
}

function GridTile({ d, idx, showTitles, selecting, selected, draggable, density, onOpen, onToggle, onAction }: TileProps) {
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
            <div title={d.notes ?? undefined} className={cn("relative overflow-hidden bg-card shadow-sm ring-1 ring-border/60 transition-shadow duration-300 group-hover:shadow-lg", density === "compact" ? "rounded-xl" : "rounded-2xl", selected && "ring-2 ring-primary", isDragging && "shadow-xl")}>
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
              {d.notes ? (
                <span className="pointer-events-none absolute inset-x-2 bottom-2 line-clamp-2 rounded-lg bg-black/55 px-2 py-1 text-[11px] leading-snug text-white opacity-0 backdrop-blur transition-opacity group-hover:opacity-100" data-testid={`text-tile-note-${d.id}`}>
                  <Icon icon="lucide:sticky-note" className="mr-1 inline h-3 w-3 align-[-2px]" />{d.notes}
                </span>
              ) : d.visitCount > 0 && (
                <span className="absolute bottom-2 right-2 rounded-full bg-black/40 px-2 py-0.5 font-mono text-[10px] text-white opacity-0 backdrop-blur transition-opacity group-hover:opacity-100">{d.visitCount} visits</span>
              )}
              {idx < 9 && density === "comfortable" && (
                <kbd className="absolute right-2 top-2 rounded-md bg-black/35 px-1.5 font-mono text-[10px] text-white opacity-0 backdrop-blur transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">{idx + 1}</kbd>
              )}
            </div>
            {showTitles && (
              <div className={cn("flex items-center gap-1.5 px-1", density === "compact" ? "mt-1" : "mt-2")}>
                <Favicon url={d.faviconUrl} domain={d.domain} className="h-3.5 w-3.5 shrink-0" />
                <span className={cn("truncate font-medium", density === "compact" ? "text-xs" : "text-[13px]")}>{d.title}</span>
                {d.notes && density === "compact" && <Icon icon="lucide:sticky-note" className="h-3 w-3 shrink-0 text-muted-foreground" />}
              </div>
            )}
          </button>
        </ContextMenuTrigger>
        <TileMenu d={d} onOpen={onOpen} onAction={onAction} />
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
  const deleting = usePendingDeletes();
  const fl = filter.toLowerCase();
  const dials = order
    .map((id) => byId.get(id))
    .filter((d): d is Dial => !!d && !deleting.has(d.id))
    .filter((d) => !fl || `${d.title} ${d.domain} ${d.notes ?? ""} ${d.tags.join(" ")}`.toLowerCase().includes(fl));
  const density: Density = (settings?.density as Density | undefined) ?? "comfortable";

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

  const reorderGroups = useReorderGroups();
  const reorderDials = useReorderDials();
  const deleteGroup = useDeleteGroup();
  const createDial = useCreateDial();
  const updateSettings = useUpdateSettings();
  const updateDial = useUpdateDial();
  const refreshDial = useRefreshDial();
  const bulk = useBulkDialAction();
  const openDial = useOpenDial();
  const gridRef = useRef<HTMLDivElement>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const selectGroup = (id: number) => { setActiveId(id); localStorage.setItem(ACTIVE_KEY, String(id)); setSelected(new Set()); setFilter(""); };
  const toggleSel = (id: number) => { setSelecting(true); setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; }); };
  const clearSel = () => { setSelecting(false); setSelected(new Set()); };

  const [dragKind, setDragKind] = useState<"tile" | "group" | null>(null);
  // Tiles can be dropped on a group tab (pointer inside the tab) or among other tiles; tabs only reorder among tabs.
  const collision: CollisionDetection = (args) => {
    const isTile = typeof args.active.id === "number";
    const tabs = args.droppableContainers.filter((c) => String(c.id).startsWith("g-"));
    if (isTile) {
      const onTab = pointerWithin({ ...args, droppableContainers: tabs });
      if (onTab.length) return onTab;
      return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => typeof c.id === "number") });
    }
    return closestCenter({ ...args, droppableContainers: tabs });
  };
  const onDragStart = (e: DragStartEvent) => setDragKind(typeof e.active.id === "number" ? "tile" : "group");
  const onDragEnd = (e: DragEndEvent) => {
    setDragKind(null);
    if (typeof e.active.id === "number") {
      const overId = e.over ? String(e.over.id) : "";
      if (overId.startsWith("g-")) return moveTileToGroup(Number(e.active.id), Number(overId.slice(2)));
      if (sortMode === "manual" && !filter) onDialDragEnd(e);
      return;
    }
    onGroupDragEnd(e);
  };
  const moveTileToGroup = (dialId: number, groupId: number) => {
    const target = visibleGroups.find((g) => g.id === groupId);
    if (!target || groupId === active?.id) return;
    setOrder((o) => o.filter((x) => x !== dialId));
    updateDial.mutate({ id: dialId, data: { groupId } }, {
      onSuccess: (x) => {
        invalidateLibrary(qc);
        toast.success(`Moved to ${target.name}`, {
          description: x.title,
          action: { label: "Undo", onClick: () => updateDial.mutate({ id: dialId, data: { groupId: active!.id } }, { onSuccess: () => invalidateLibrary(qc) }) },
        });
      },
      onError: (err) => { toast.error(errMessage(err)); invalidateLibrary(qc); },
    });
  };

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
    if (a === "openall") void openGroup(g);
  };

  const openGroup = async (g: Group) => {
    const tk = getUnlockToken(g.id);
    if (g.isLocked && !tk) { toast.error("Unlock this group first"); return; }
    const list = g.id === active?.id && items ? items : (await qc.fetchQuery({
      queryKey: getListDialsQueryKey({ groupId: g.id, sort: SORT_TO_DIAL[sortMode], limit: 500, ...(tk ? { unlockToken: tk } : {}) }),
    }) as { items: Dial[] } | undefined)?.items ?? [];
    void openAllInTabs(list.filter((d) => !deleting.has(d.id)).map((d) => d.url));
  };

  const saveUrl = (url: string, how: string) => {
    if (!active) { toast.error("Create a group first, then paste again."); return; }
    const id = toast.loading(`Saving ${url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)}`);
    createDial.mutate({ data: { url, groupId: active.id } }, {
      onSuccess: (d) => { toast.success(`${how} to ${active.name}`, { id, description: d.title }); invalidateLibrary(qc); },
      onError: (e) => toast.error(errMessage(e, "Couldn't save that link"), { id }),
    });
  };
  const saveRef = useRef(saveUrl);
  saveRef.current = saveUrl;

  // Paste a link anywhere on Home (outside text fields) to save it into the open group.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target) || document.querySelector("[role=dialog]")) return;
      const url = extractUrl(e.clipboardData?.getData("text/plain"));
      if (!url) return;
      e.preventDefault();
      saveRef.current(url, "Pasted");
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  // Drag a link from another tab or the address bar onto Home.
  const [dropping, setDropping] = useState(false);
  const dropDepth = useRef(0);
  const onDragEnter = (e: React.DragEvent) => { if (!hasDroppableLink(e.dataTransfer)) return; dropDepth.current++; setDropping(true); };
  const onDragLeave = () => { dropDepth.current = Math.max(0, dropDepth.current - 1); if (!dropDepth.current) setDropping(false); };
  const onDragOver = (e: React.DragEvent) => { if (hasDroppableLink(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } };
  const onDrop = (e: React.DragEvent) => {
    dropDepth.current = 0; setDropping(false);
    const url = urlFromDataTransfer(e.dataTransfer);
    if (!url) return;
    e.preventDefault();
    saveUrl(url, "Saved");
  };

  // 1-9 open the matching tile, N adds a link.
  const dialsRef = useRef(dials);
  dialsRef.current = dials;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target) || document.querySelector("[role=dialog]")) return;
      if (/^[1-9]$/.test(e.key)) {
        const d = dialsRef.current[Number(e.key) - 1];
        if (d) { e.preventDefault(); openDial(d); }
      } else if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        setAddOpen(true);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [openDial]);

  const setDensity = (v: Density) => {
    qc.setQueryData(getGetSettingsQueryKey(), (o: Settings | undefined) => (o ? { ...o, density: v } : o));
    updateSettings.mutate({ data: { density: v } }, { onError: () => qc.invalidateQueries({ queryKey: getGetSettingsQueryKey() }) });
  };

  const tileAction = (a: string, d: Dial) => {
    if (a === "edit") setDrawerId(d.id);
    if (a === "move") setMoveIds([d.id]);
    if (a === "collection") setColIds([d.id]);
    if (a === "select") toggleSel(d.id);
    if (a === "copy") { copyText(d.url); toast.success("Link copied"); }
    if (a === "refresh") refreshDial.mutate({ id: d.id }, { onSuccess: () => { toast.success("Fetching a fresh picture"); invalidateLibrary(qc); } });
    if (a === "pin") updateDial.mutate({ id: d.id, data: { pinned: !d.pinned } }, { onSuccess: (x) => { toast.success(x.pinned ? "Pinned to the top" : "Unpinned"); invalidateLibrary(qc); } });
    if (a === "delete") deleteWithUndo(qc, [d.id], `Deleted “${d.title}”`);
  };

  const runBulk = (action: "pin" | "unpin" | "refresh_thumbnail" | "delete") => {
    const ids = [...selected];
    if (action === "delete") {
      deleteWithUndo(qc, ids, `Deleted ${ids.length} link${ids.length === 1 ? "" : "s"}`);
      clearSel();
      return;
    }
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

  const draggable = !selecting;
  const reorderable = sortMode === "manual" && !filter;
  const cols = Math.min(14, (settings?.columns ?? 5) + (density === "compact" ? 2 : 0));

  if (groupsQ.isError) return <ErrorState message="Your groups didn't load. Your links are safe; this is usually a dropped connection." onRetry={() => groupsQ.refetch()} />;

  return (
    <div
      className={cn("relative mx-auto", TILE_MAX[settings?.tileSize ?? "md"])}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <AnimatePresence>
        {dropping && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-primary/10 backdrop-blur-sm lg:pl-[244px]">
            <div className="glass-strong flex items-center gap-3 rounded-2xl border-2 border-dashed border-primary px-6 py-4 text-sm font-medium">
              <Icon icon="lucide:link-2" className="h-5 w-5 text-primary" />Drop to save to {active?.name ?? "your cove"}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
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
          <div className="glass hidden items-center rounded-xl p-0.5 sm:flex" role="radiogroup" aria-label="Density">
            {DENSITY.map((o) => (
              <button key={o.id} role="radio" aria-checked={density === o.id} title={o.label} onClick={() => setDensity(o.id)} className={cn("rounded-lg p-1.5 transition", density === o.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")} data-testid={`button-density-${o.id}`}>
                <Icon icon={o.icon} className="h-4 w-4" />
              </button>
            ))}
          </div>
          <Button variant="outline" onClick={() => (selecting ? clearSel() : setSelecting(true))} className="glass" data-testid="button-select-mode">
            <Icon icon={selecting ? "lucide:x" : "lucide:square-check"} />{selecting ? "Done" : "Select"}
          </Button>
          <Button onClick={() => setAddOpen(true)} disabled={!active} data-testid="button-add-dial"><Icon icon="lucide:plus" />Add</Button>
        </div>
      </div>

      <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragKind(null)}>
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
          <SortableContext items={visibleGroups.map((g) => `g-${g.id}`)} strategy={dragKind === "tile" ? () => null : horizontalListSortingStrategy}>
            {visibleGroups.map((g) => <GroupTab key={g.id} g={g} active={g.id === active?.id} onSelect={() => selectGroup(g.id)} onMenu={groupMenu(g)} />)}
          </SortableContext>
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
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => runBulk("delete")} data-testid="button-bulk-delete"><Icon icon="lucide:trash-2" /></Button>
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
        <ErrorState message={`“${active?.name}” didn't load. Nothing was lost; try again in a moment.`} onRetry={() => dialsQ.refetch()} />
      ) : !dialsQ.isLoading && active && dials.length === 0 && !filter ? (
        <EmptyState
          icon="lucide:link-2"
          title={`${active.name} is empty`}
          body={<>Save the sites you open every day here. You can also paste a link anywhere on this page, or drag one in from another tab.</>}
          action={<Button onClick={() => setAddOpen(true)} data-testid="button-empty-add-dial"><Icon icon="lucide:plus" />Save a link</Button>}
        />
      ) : (
          <SortableContext items={dials.map((d) => d.id)} strategy={!reorderable ? () => null : density === "list" ? verticalListSortingStrategy : rectSortingStrategy}>
            <div ref={gridRef} onKeyDownCapture={onGridKey} className={density === "list" ? "dial-list" : cn("dial-grid", density === "compact" && "is-compact")} style={{ ["--cols" as string]: cols }} key={`${active?.id}-${density}`}>
              {dialsQ.isLoading || groupsQ.isLoading ? <TileSkeletons n={cols * 2} /> : (
                <AnimatePresence mode="popLayout">
                  {dials.map((d, i) => (
                    <DialTile key={d.id} d={d} idx={i} density={density} showTitles={settings?.showTitles ?? true} selecting={selecting} selected={selected.has(d.id)} draggable={draggable} onOpen={openDial} onToggle={toggleSel} onAction={tileAction} />
                  ))}
                  {!filter && density !== "list" && (
                    <motion.button key="add" layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={() => setAddOpen(true)} className="group flex aspect-[16/10] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border/80 text-muted-foreground transition hover:border-primary/50 hover:bg-primary/5 hover:text-primary" data-testid="button-add-tile">
                      <Icon icon="lucide:plus" className="h-6 w-6 transition-transform group-hover:rotate-90" />
                      <span className="text-xs font-medium">Save a link</span>
                    </motion.button>
                  )}
                </AnimatePresence>
              )}
            </div>
          </SortableContext>
      )}
      </DndContext>
      {!dialsQ.isLoading && active && !needsUnlock && dials.length === 0 && filter && (
        <EmptyState
          className="mt-4"
          icon="lucide:search-x"
          title={`Nothing in ${active.name} matches “${filter}”`}
          body="The filter checks titles, sites, tags and notes in this group only."
          action={<Button variant="outline" onClick={() => setFilter("")} data-testid="button-clear-filter"><Icon icon="lucide:x" />Clear filter</Button>}
        />
      )}
      {active && !needsUnlock && dials.length > 0 && (
        <p className="mt-10 text-center text-xs text-muted-foreground/80">
          Press 1–9 to open · Paste or drop a link to save · Drag a tile onto a group to move it · Press ? for all shortcuts
        </p>
      )}

      <AddDialDialog open={addOpen} onOpenChange={setAddOpen} groupId={active?.id} />
      <GroupDialog open={groupDlg.open} group={groupDlg.group} onOpenChange={(o) => setGroupDlg((s) => ({ ...s, open: o }))} onCreated={(g) => selectGroup(g.id)} />
      <PasswordDialog group={pwGroup} onOpenChange={(o) => !o && setPwGroup(null)} />
      <ShareDialog group={shareGroup} onOpenChange={(o) => !o && setShareGroup(null)} />
      <DialDrawer id={drawerId} onOpenChange={(o) => !o && setDrawerId(null)} />
      {moveIds && <MoveDialog ids={moveIds} open onOpenChange={(o) => !o && setMoveIds(null)} onDone={clearSel} />}
      {colIds && <CollectionPickDialog ids={colIds} open onOpenChange={(o) => !o && setColIds(null)} onDone={clearSel} />}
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

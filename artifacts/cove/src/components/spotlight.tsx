import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { AnimatePresence, motion } from "framer-motion";
import {
  useSearchDials, getSearchDialsQueryKey, useListDials, getListDialsQueryKey, type Dial,
} from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Favicon, Pill } from "@/components/common";
import { useDebounced, useOpenDial } from "@/lib/cove";
import { searchLocal, useSpotlightIndex } from "@/lib/spotlight-cache";
import { useSwitchWorkspace, useWorkspaces } from "@/lib/workspaces";
import { cn } from "@/lib/utils";

const HINTS = ["switch workspace", "saved this week", "most visited", "older than a year", "site:github.com", "group:Work", "tag:design", "year:2024"];

type Command = { id: string; label: string; hint: string; icon: string; run: () => void };

export function SpotlightPanel({
  onOpened, onEscape, onShortcuts, focusSignal = 0, standalone = false,
}: { onOpened?: () => void; onEscape?: () => void; onShortcuts?: () => void; focusSignal?: number; standalone?: boolean }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dq = useDebounced(q.trim(), 160);
  const openDial = useOpenDial();

  const search = useSearchDials({ q: dq, limit: 12 }, { query: { enabled: dq.length > 0, queryKey: getSearchDialsQueryKey({ q: dq, limit: 12 }), placeholderData: (p) => p } });
  const top = useListDials({ sort: "most_visited", limit: 8 }, { query: { enabled: dq.length === 0, queryKey: getListDialsQueryKey({ sort: "most_visited", limit: 8 }) } });

  const localIndex = useSpotlightIndex();
  // Server results when we have them; otherwise answer instantly from the local index
  // (first keystrokes, slow network, or offline).
  const offline = dq ? search.isError || (!search.data && search.isFetching) : top.isError || (!top.data && top.isLoading);
  const items: { dial: Dial; matchedOn?: string[] }[] = useMemo(() => {
    if (offline && localIndex.length) return searchLocal(localIndex, dq, dq ? 12 : 8).map((d) => ({ dial: d }));
    return dq ? (search.data?.results ?? []).map((r) => ({ dial: r.dial, matchedOn: r.matchedOn })) : (top.data?.items ?? []).map((d) => ({ dial: d }));
  }, [dq, search.data, top.data, offline, localIndex]);
  const usingLocal = offline && localIndex.length > 0;

  // Commands: switch workspace ("work", "switch", "workspace personal") and show shortcuts.
  const ws = useWorkspaces();
  const switchTo = useSwitchWorkspace();
  const commands: Command[] = useMemo(() => {
    const ql = dq.toLowerCase();
    if (!ql) return [];
    const first = ql.split(" ")[0]!;
    const generic = first.length >= 2 && ["switch", "workspace", "ws"].some((w) => w.startsWith(first) || first === w);
    const rest = generic ? ql.slice(first.length).replace(/^\s*(to\s+)?/, "").trim() : "";
    const list: Command[] = ws.items
      .filter((w) => w.id !== ws.active?.id && (generic ? !rest || w.name.toLowerCase().includes(rest) : w.name.toLowerCase().includes(ql)))
      .map((w) => ({
        id: `ws-${w.id}`,
        label: `Switch to ${w.name}`,
        hint: "Workspace",
        icon: w.icon ?? "lucide:house",
        run: () => switchTo(w),
      }));
    if (onShortcuts && ("keyboard shortcuts".includes(ql) || ql === "?")) {
      list.push({ id: "keys", label: "Keyboard shortcuts", hint: "Help", icon: "lucide:keyboard", run: onShortcuts });
    }
    return list.slice(0, 4);
  }, [dq, ws.items, ws.active?.id, switchTo, onShortcuts]);
  const total = commands.length + items.length;

  useEffect(() => setActive(0), [dq]);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusSignal]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (d: Dial) => {
    openDial(d);
    setQ("");
    onOpened?.();
  };

  const runCommand = (c: Command) => {
    setQ("");
    onOpened?.();
    c.run();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, total - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (active < commands.length) { runCommand(commands[active]!); return; }
      const it = items[active - commands.length];
      if (it) choose(it.dial);
    }
    else if (e.key === "Escape") { e.preventDefault(); onEscape?.(); }
  };

  return (
    <div className={cn("flex max-h-[min(560px,80dvh)] flex-col overflow-hidden rounded-[22px]", standalone && "glass-strong")} onKeyDown={onKey}>
      <div className="flex items-center gap-3 border-b border-border/60 px-5 py-4">
        <Icon icon="lucide:search" className="h-5 w-5 shrink-0 text-primary" />
        <input
          ref={inputRef}
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find anything you've saved…"
          className="min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-muted-foreground/70"
          data-testid="input-spotlight"
        />
        {search.isFetching && dq && <Icon icon="lucide:loader-circle" className="h-4 w-4 animate-spin text-muted-foreground" />}
        <kbd className="hidden rounded-md border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:block">esc</kbd>
      </div>

      {dq && (search.data?.filters?.length ?? 0) > 0 && (
        <div className="flex flex-wrap gap-1.5 border-b border-border/50 px-5 py-2.5">
          {search.data!.filters.map((f) => (
            <motion.span key={`${f.key}-${f.value}`} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="inline-flex items-center gap-1 rounded-full bg-primary/12 px-2.5 py-1 text-xs font-medium text-primary" data-testid={`chip-filter-${f.key}`}>
              <Icon icon="lucide:sparkles" className="h-3 w-3" />{f.label}
            </motion.span>
          ))}
          {search.data!.text && <span className="px-1 py-1 text-xs text-muted-foreground">+ “{search.data!.text}”</span>}
        </div>
      )}

      <div ref={listRef} className="scroll-thin min-h-0 flex-1 overflow-y-auto p-2">
        {!dq && <div className="eyebrow px-3 pb-1 pt-2">Most opened</div>}
        {commands.map((c, i) => (
          <button
            key={c.id}
            data-idx={i}
            onMouseMove={() => setActive(i)}
            onClick={() => runCommand(c)}
            className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors", i === active ? "bg-primary/10" : "hover:bg-muted/60")}
            data-testid={`spotlight-command-${c.id}`}
          >
            <span className="flex h-10 w-16 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon icon={c.icon} className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.label}</span>
            <Pill>{c.hint}</Pill>
            {i === active && <Icon icon="lucide:corner-down-left" className="h-4 w-4 shrink-0 text-primary" />}
          </button>
        ))}
        <AnimatePresence initial={false}>
          {items.map(({ dial, matchedOn }, j) => { const i = j + commands.length; return (
            <motion.button
              layout="position"
              key={dial.id}
              data-idx={i}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i * 0.02, 0.2) } }}
              onMouseMove={() => setActive(i)}
              onClick={() => choose(dial)}
              className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors", i === active ? "bg-primary/10" : "hover:bg-muted/60")}
              data-testid={`spotlight-result-${dial.id}`}
            >
              <div className="relative h-10 w-16 shrink-0 overflow-hidden rounded-lg bg-muted">
                {dial.thumbnailUrl ? <img src={dial.thumbnailUrl} alt="" className="h-full w-full object-cover object-top" /> : <div className="flex h-full items-center justify-center"><Favicon url={dial.faviconUrl} domain={dial.domain} className="h-5 w-5" /></div>}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{dial.title}</div>
                <div className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                  <Favicon url={dial.faviconUrl} domain={dial.domain} className="h-3 w-3" />
                  {dial.domain}
                  {dial.groupName && <span className="opacity-60">· {dial.groupName}</span>}
                  {dial.inbox && <span className="opacity-60">· Inbox</span>}
                </div>
                {dial.notes && <div className="truncate text-xs italic text-muted-foreground/90"><Icon icon="lucide:sticky-note" className="mr-1 inline h-3 w-3 align-[-2px]" />{dial.notes}</div>}
              </div>
              <div className="hidden shrink-0 items-center gap-1 sm:flex">
                {dial.contentType && <Pill>{dial.contentType}</Pill>}
                {matchedOn?.slice(0, 1).map((m) => <Pill key={m} className="bg-dawn/15 text-dawn">{m}</Pill>)}
              </div>
              {i === active && <Icon icon="lucide:corner-down-left" className="h-4 w-4 shrink-0 text-primary" />}
            </motion.button>
          ); })}
        </AnimatePresence>
        {(search.isError || top.isError) && usingLocal && (
          <div className="flex items-center gap-1.5 px-3 pb-1 text-[11px] text-muted-foreground" data-testid="text-spotlight-offline">
            <Icon icon="lucide:cloud-off" className="h-3 w-3" />Offline: showing saved copy
          </div>
        )}
        {dq && !search.isLoading && !usingLocal && total === 0 && (
          <div className="px-4 py-10 text-center">
            <Icon icon="lucide:waves" className="mx-auto h-6 w-6 text-muted-foreground" />
            <p className="mt-2 text-sm text-muted-foreground">Nothing washed up for “{dq}”.</p>
          </div>
        )}
        {!usingLocal && ((search.isLoading && dq) || (top.isLoading && !dq)) ? (
          <div className="space-y-1.5 p-1">{[0, 1, 2, 3].map((i) => <div key={i} className="shimmer h-14 rounded-xl bg-muted/70" />)}</div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 px-4 py-2.5">
        <span className="mr-1 text-[11px] text-muted-foreground">Try</span>
        {HINTS.map((h) => (
          <button key={h} onClick={() => { setQ(h); inputRef.current?.focus(); }} className="rounded-full border border-border/70 px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground transition hover:border-primary/40 hover:text-primary" data-testid={`hint-${h}`}>
            {h}
          </button>
        ))}
        <span className="ml-auto hidden items-center gap-2 text-[10.5px] text-muted-foreground md:flex">
          <kbd className="font-mono">↑↓</kbd> move <kbd className="font-mono">↵</kbd> open
        </span>
      </div>
    </div>
  );
}

export function SpotlightDialog({ open, onOpenChange, onShortcuts }: { open: boolean; onOpenChange: (o: boolean) => void; onShortcuts?: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong top-[18%] max-w-2xl translate-y-0 gap-0 rounded-[22px] p-0 [&>button]:hidden">
        <DialogTitle className="sr-only">Spotlight</DialogTitle>
        {open && <SpotlightPanel onOpened={() => onOpenChange(false)} onEscape={() => onOpenChange(false)} onShortcuts={onShortcuts} />}
      </DialogContent>
    </Dialog>
  );
}

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListDials, getListDialsQueryKey, useListSearchHistory, getListSearchHistoryQueryKey,
  useGetLibraryFacets, getGetLibraryFacetsQueryKey, useListGroups, getListGroupsQueryKey,
  addSearchHistory, clearSearchHistory, pinSearchResult, unpinSearchResult, blockSearchDomain, createDial, type Dial,
} from "@workspace/api-client-react";
import { CoveMark } from "@/components/common";
import { GO_TO } from "@/components/shortcuts";
import { useAppearance, useSaveSettings } from "@/lib/appearance";
import { THEMES } from "@/lib/themes";
import { invalidateLibrary, useOpenDial } from "@/lib/cove";
import { isDesktop, openExternal } from "@/lib/desktop";
import { searchIndex } from "@/lib/search/index-store";
import { rememberSelection, useIndexRevision, useLocalTop, useSearch } from "@/lib/search/use-search";
import { removeSearch, saveSearch, useSavedSearches } from "@/lib/search/saved-searches";
import { useSwitchWorkspace, useWorkspaces } from "@/lib/workspaces";
import { cn } from "@/lib/utils";
import { ActionsMenu, type SpotlightAction } from "./actions";
import { buildCommands, type Command } from "./commands";
import { FilterChips, SearchBox } from "./filter-input";
import {
  PLACEHOLDERS, TRY_EXAMPLES, commandText, filterSuggestions, textFragment, toServerQuery, typingFilter, withoutFilter,
  type FilterSource, type Suggestion,
} from "./model";
import { Preview, RowHint } from "./preview";
import { ResultRow, SimpleRow, type DialItem } from "./result-row";

const SEARCH_LIMIT = 12;
const TOP_LIMIT = 8;
const HISTORY = { limit: 6 } as const;
const TOP_PARAMS = { sort: "most_visited" as const, limit: TOP_LIMIT };
const STALE = 5 * 60 * 1000;

type Row =
  | { kind: "suggest"; key: string; s: Suggestion }
  | { kind: "command"; key: string; c: Command }
  | { kind: "recent"; key: string; query: string; j: number }
  | { kind: "saved"; key: string; query: string; j: number }
  | { kind: "save"; key: string; saved: boolean }
  | { kind: "try"; key: string; query: string; label: string }
  | { kind: "link"; key: string; item: DialItem; n: number };
type Section = { id: string; title: string; rows: Row[]; aside?: ReactNode };

export type SpotlightPanelProps = {
  onOpened?: () => void;
  onEscape?: () => void;
  onShortcuts?: () => void;
  /** In-app only: go to a page of Cove. */
  onNavigate?: (href: string) => void;
  /** In-app only: open the "Save a link" dialog. */
  onAddLink?: () => void;
  /** In-app only: open the details drawer for a link. */
  onEdit?: (id: string) => void;
  /** Desktop tray window only. */
  onOpenMainWindow?: () => void;
  onChangeShortcut?: () => void;
  /** Bumped each time the tray window is shown: start fresh. */
  focusSignal?: number;
  /** The floating desktop window (no dialog around it). */
  standalone?: boolean;
  /** The global shortcut, shown in the tray window's footer. */
  shortcutLabel?: string | null;
};

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-border/80 bg-card/70 px-1 font-sans text-[10px] leading-4 text-muted-foreground">{children}</kbd>;
}

function KeyHint({ keys, label, onClick }: { keys: string[]; label: string; onClick?: () => void }) {
  const body = (
    <>
      {keys.map((k) => <Kbd key={k}>{k}</Kbd>)}
      <span>{label}</span>
    </>
  );
  return onClick ? (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="flex items-center gap-1 rounded px-1 transition hover:text-foreground"
      data-testid="button-spotlight-actions"
    >{body}</button>
  ) : <span className="flex items-center gap-1">{body}</span>;
}

export function SpotlightPanel({
  onOpened, onEscape, onShortcuts, onNavigate, onAddLink, onEdit, onOpenMainWindow, onChangeShortcut,
  focusSignal = 0, standalone = false, shortcutLabel,
}: SpotlightPanelProps) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [menu, setMenu] = useState<{ open: boolean; active: number }>({ open: false, active: 0 });
  const [notice, setNotice] = useState<string | null>(null);
  const [digits, setDigits] = useState(false);
  const [ph, setPh] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const qc = useQueryClient();
  const openDial = useOpenDial();
  // Ctrl+digit switches tabs in browsers, so the web app uses Alt+digit.
  const digitMod = standalone || isDesktop() ? "Ctrl" : "Alt";

  const cmdText = commandText(q);
  const commandMode = cmdText !== null;
  const trimmedQ = q.trim();
  const sq = toServerQuery(trimmedQ);
  const searching = !commandMode && trimmedQ.length > 0;

  // ---------------------------------------------------------------- data
  // Two tiers: the on-device copy of the whole library answers on every keystroke (so one letter
  // already finds links), and the server answers a moment later with filters, phrases and page text.
  const res = useSearch({ query: sq, enabled: searching, limit: SEARCH_LIMIT, refreshSignal: focusSignal });
  const top = useListDials(TOP_PARAMS, { query: { enabled: !searching && !commandMode, queryKey: getListDialsQueryKey(TOP_PARAMS) } });
  const history = useListSearchHistory(HISTORY, { query: { enabled: !q.trim(), queryKey: getListSearchHistoryQueryKey(HISTORY) } });
  const indexRevision = useIndexRevision();
  const localTop = useLocalTop(TOP_LIMIT, !searching && !commandMode);

  const needFacets = typingFilter(q) !== null;
  const facets = useGetLibraryFacets({ query: { enabled: needFacets, queryKey: getGetLibraryFacetsQueryKey(), staleTime: STALE } });
  const groups = useListGroups(undefined, { query: { enabled: needFacets, queryKey: getListGroupsQueryKey(), staleTime: STALE } });

  const offline = searching ? res.offline : !commandMode && top.isError && localTop.length > 0;
  const links: DialItem[] = useMemo(() => {
    if (commandMode) return [];
    if (searching) return res.items;
    return top.data ? top.data.items.map((d) => ({ dial: d })) : localTop;
  }, [commandMode, searching, res.items, top.data, localTop]);
  const noResults = searching && res.noResults;
  const terms = res.text;

  const filterSource: FilterSource = useMemo(() => {
    const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];
    const year = new Date().getFullYear();
    const f = facets.data;
    // Until the server's lists arrive, suggest values from the on-device copy of the library.
    const mine = needFacets && !(f && groups.data) ? searchIndex.engine.items : [];
    return {
      site: f ? f.domains.map((x) => x.value) : uniq(mine.map((d) => d.domain)),
      tag: f ? f.tags.map((x) => x.value) : uniq(mine.flatMap((d) => d.tags)),
      group: groups.data ? groups.data.map((g) => g.name) : uniq(mine.map((d) => d.groupName)),
      type: f ? f.contentTypes.map((x) => x.value) : uniq(mine.map((d) => d.contentType)),
      year: Array.from({ length: 8 }, (_, i) => String(year - i)),
    };
    // `indexRevision` changes when the on-device copy is (re)loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facets.data, groups.data, needFacets, indexRevision]);
  const suggestions = useMemo(() => (commandMode ? [] : filterSuggestions(q, filterSource)), [commandMode, q, filterSource]);

  // ---------------------------------------------------------------- feedback
  const say = useCallback((text: string) => {
    setNotice(text);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 3200);
  }, []);
  useEffect(() => () => clearTimeout(noticeTimer.current), []);

  const refreshSearch = () => qc.invalidateQueries({ queryKey: ["/api/search"] });
  const remember = () => {
    if (searching && trimmedQ.length >= 2) {
      void addSearchHistory({ query: trimmedQ }).then(() => qc.invalidateQueries({ queryKey: getListSearchHistoryQueryKey(HISTORY) })).catch(() => undefined);
    }
  };
  const finish = () => {
    setQ("");
    setMenu({ open: false, active: 0 });
    onOpened?.();
  };

  // ---------------------------------------------------------------- commands
  const ws = useWorkspaces();
  const switchTo = useSwitchWorkspace();
  const { baseThemeId } = useAppearance();
  const saveSettings = useSaveSettings();
  const pages = useMemo(() => Object.values(GO_TO), []);
  const commands = useMemo(() => buildCommands({
    query: commandMode ? cmdText ?? "" : q,
    commandMode,
    workspaces: ws.items,
    activeWorkspaceId: ws.active?.id,
    themes: THEMES,
    currentThemeId: baseThemeId,
    pages,
    noResults,
    run: {
      switchWorkspace: (id) => { const w = ws.items.find((x) => x.id === id); if (w) switchTo(w); },
      setTheme: (id) => { const t = THEMES.find((x) => x.id === id); if (t) saveSettings({ themeId: t.id }); },
      setMode: (m) => saveSettings({ themeMode: m }),
      saveUrl: (url) => {
        say("Saving…");
        void createDial({ url, inbox: true })
          .then((d) => { say(`Saved “${d.title || d.domain}” to your Inbox`); setQ(""); return invalidateLibrary(qc); })
          .catch(() => say("Couldn't save that link"));
      },
      webSearch: (text) => void openExternal(`https://www.google.com/search?q=${encodeURIComponent(text)}`),
      navigate: onNavigate,
      addLink: onAddLink,
      showShortcuts: onShortcuts,
      openMainWindow: onOpenMainWindow,
      changeShortcut: onChangeShortcut,
    },
  }, commandMode ? 20 : 6), [
    commandMode, cmdText, q, ws.items, ws.active?.id, baseThemeId, pages, noResults, switchTo, saveSettings, say, qc,
    onNavigate, onAddLink, onShortcuts, onOpenMainWindow, onChangeShortcut,
  ]);

  // ---------------------------------------------------------------- sections
  const savedSearches = useSavedSearches();
  const isSavedQuery = useMemo(() => savedSearches.some((s) => s.toLowerCase() === trimmedQ.replace(/\s+/g, " ").toLowerCase()), [savedSearches, trimmedQ]);
  const recent = useMemo(() => {
    if (q.trim()) return [];
    const saved = new Set(savedSearches.map((s) => s.toLowerCase()));
    return (history.data ?? []).map((h) => h.query).filter((r) => !saved.has(r.toLowerCase()));
  }, [q, history.data, savedSearches]);
  const sections: Section[] = useMemo(() => {
    const out: Section[] = [];
    const linkRows = (items: DialItem[], from = 0): Row[] => items.map((item, i) => ({ kind: "link", key: `link-${item.dial.id}`, item, n: from + i }));
    if (suggestions.length) {
      out.push({ id: "filters", title: "Filters", rows: suggestions.map((s) => ({ kind: "suggest", key: `s-${s.id}`, s })) });
    }
    if (commandMode) {
      out.push({ id: "commands", title: "Commands", rows: commands.map((c) => ({ kind: "command", key: `c-${c.id}`, c })) });
      return out;
    }
    if (!q.trim()) {
      if (savedSearches.length) out.push({ id: "saved", title: "Saved searches", rows: savedSearches.map((s, j) => ({ kind: "saved", key: `sv-${s}`, query: s, j })) });
      if (recent.length) out.push({ id: "recent", title: "Recent searches", rows: recent.map((r, j) => ({ kind: "recent", key: `r-${r}`, query: r, j })) });
      if (links.length) out.push({ id: "top", title: "Most opened", rows: linkRows(links) });
      out.push({ id: "try", title: "Try", rows: TRY_EXAMPLES.map((t) => ({ kind: "try", key: `t-${t.query}`, query: t.query, label: t.label })) });
      return out;
    }
    const main = commands.filter((c) => !c.fallback);
    const more = commands.filter((c) => c.fallback);
    // With one or two letters you're almost always after a bookmark: links first, commands below.
    const bookmarksFirst = q.trim().length <= 2;
    const commandSection: Section | null = main.length
      ? { id: "commands", title: "Commands", rows: main.map((c) => ({ kind: "command", key: `c-${c.id}`, c })) }
      : null;
    if (commandSection && !bookmarksFirst) out.push(commandSection);
    if (links.length) {
      if ((!main.length || bookmarksFirst) && !suggestions.length) {
        out.push({ id: "tophit", title: "Top hit", rows: linkRows(links.slice(0, 1)) });
        if (links.length > 1) out.push({ id: "links", title: `Links · ${links.length - 1}`, rows: linkRows(links.slice(1), 1) });
      } else {
        out.push({ id: "links", title: `Links · ${links.length}`, rows: linkRows(links) });
      }
    }
    if (commandSection && bookmarksFirst) out.push(commandSection);
    const moreRows: Row[] = more.map((c) => ({ kind: "command", key: `c-${c.id}`, c }));
    if (q.trim().length >= 2) moreRows.unshift({ kind: "save", key: "save-search", saved: isSavedQuery });
    if (moreRows.length) out.push({ id: "more", title: "More", rows: moreRows });
    return out;
  }, [suggestions, commandMode, commands, q, recent, links, savedSearches, isSavedQuery]);
  const rows = useMemo(() => sections.flatMap((s) => s.rows), [sections]);
  const linkList = useMemo(() => rows.filter((r): r is Extract<Row, { kind: "link" }> => r.kind === "link"), [rows]);
  const current: Row | undefined = rows[Math.min(active, rows.length - 1)];
  const currentLink = current?.kind === "link" ? current.item : null;

  // ---------------------------------------------------------------- effects
  useEffect(() => { setActive(0); setMenu({ open: false, active: 0 }); }, [q]);
  useEffect(() => { if (active >= rows.length && rows.length) setActive(rows.length - 1); }, [active, rows.length]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);
  useEffect(() => {
    if (q) return;
    const t = setInterval(() => setPh((p) => (p + 1) % PLACEHOLDERS.length), 4000);
    return () => clearInterval(t);
  }, [q]);
  // Tray window: every time it's shown, start from a clean slate.
  const refetchTop = top.refetch;
  const refetchHistory = history.refetch;
  useEffect(() => {
    if (standalone && focusSignal > 0) {
      setQ("");
      setActive(0);
      setMenu({ open: false, active: 0 });
      void refetchTop();
      void refetchHistory();
    }
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusSignal, standalone, refetchTop, refetchHistory]);
  // Show the number keys while the modifier is held.
  useEffect(() => {
    const key = digitMod === "Ctrl" ? "Control" : "Alt";
    const down = (e: KeyboardEvent) => { if (e.key === key) setDigits(true); };
    const up = (e: KeyboardEvent) => { if (e.key === key) setDigits(false); };
    const blur = () => setDigits(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, [digitMod]);

  // ---------------------------------------------------------------- actions
  const openLink = (it: DialItem, atPassage = true) => {
    remember();
    // Teach search which link you want for this query, so it ranks higher next time.
    if (searching) rememberSelection(sq, it.dial.id);
    const p = it.passage;
    // Jump to the matching paragraph with a text fragment when we know it.
    const frag = atPassage && p && p.charStart >= 0 ? textFragment(p.text) : "";
    openDial(frag ? { ...it.dial, url: `${it.dial.url.split("#")[0]}#:~:text=${frag}` } : it.dial);
    finish();
  };
  const copy = (text: string, done: string) => {
    void navigator.clipboard.writeText(text).then(() => say(done)).catch(() => say("Couldn't copy to the clipboard"));
  };
  const togglePin = (d: Dial, pinned: boolean) => {
    const p = pinned ? unpinSearchResult({ query: sq, dialId: d.id }) : pinSearchResult({ query: sq, dialId: d.id });
    void p.then(() => { say(pinned ? "Unpinned from this search" : `Pinned to the top for “${trimmedQ}”`); return refreshSearch(); })
      .catch(() => say("Couldn't update the pin"));
  };
  const toggleSaved = () => {
    if (trimmedQ.length < 2) return;
    if (isSavedQuery) { removeSearch(trimmedQ); say("Removed from saved searches"); }
    else { saveSearch(trimmedQ); say(`Saved “${trimmedQ}”. Find it when Spotlight opens.`); }
  };
  const hideDomain = (d: Dial) => {
    void blockSearchDomain({ domain: d.domain })
      // The on-device index is trusted for 30s, so ask the server for a fresh copy now or the link would linger.
      .then(() => { say(`${d.domain} is hidden from search. Undo in Settings → Search.`); return Promise.all([refreshSearch(), searchIndex.refresh()]); })
      .catch(() => say("Couldn't hide that site"));
  };

  const actionsFor = (it: DialItem): SpotlightAction[] => {
    const d = it.dial;
    const list: SpotlightAction[] = [
      { id: "open", label: it.passage ? "Open at the matching text" : "Open", icon: "lucide:arrow-up-right", keys: "↵", run: () => openLink(it) },
    ];
    if (it.passage) list.push({ id: "open-top", label: "Open from the top", icon: "lucide:external-link", run: () => openLink(it, false) });
    list.push(
      { id: "copy", label: "Copy link", icon: "lucide:link", keys: "Ctrl ↵", run: () => copy(d.url, "Link copied") },
      { id: "copy-md", label: "Copy as Markdown", icon: "lucide:file-code", run: () => copy(`[${d.title || d.domain}](${d.url})`, "Markdown link copied") },
    );
    if (onEdit) list.push({ id: "edit", label: "Edit details", icon: "lucide:pencil", run: () => { const id = d.id; finish(); onEdit(id); } });
    if (searching && res.fromServer) {
      list.push(
        {
          id: "pin", label: it.searchPinned ? "Unpin from this search" : "Pin to the top for this search", icon: it.searchPinned ? "lucide:pin-off" : "lucide:pin",
          testId: `button-search-pin-${d.id}`, run: () => togglePin(d, !!it.searchPinned),
        },
        { id: "hide", label: `Never show ${d.domain} in search`, icon: "lucide:eye-off", danger: true, testId: `button-search-hide-${d.id}`, run: () => hideDomain(d) },
      );
    }
    return list;
  };
  const menuActions = menu.open && currentLink ? actionsFor(currentLink) : [];
  const openMenu = () => { if (currentLink) setMenu({ open: true, active: 0 }); };
  const runAction = (a: SpotlightAction) => {
    setMenu({ open: false, active: 0 });
    a.run();
  };

  const runRow = (r: Row) => {
    switch (r.kind) {
      case "link": openLink(r.item); return;
      case "suggest": setQ(r.s.query); return;
      case "recent":
      case "saved":
      case "try": setQ(r.query); inputRef.current?.focus(); return;
      case "save": toggleSaved(); return;
      case "command":
        if (r.c.keepOpen) { r.c.run(); return; }
        finish();
        r.c.run();
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (menu.open) {
      const n = menuActions.length;
      if (e.key === "ArrowDown") { e.preventDefault(); setMenu((m) => ({ ...m, active: (m.active + 1) % n })); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setMenu((m) => ({ ...m, active: (m.active - 1 + n) % n })); }
      else if (e.key === "Enter") { e.preventDefault(); const a = menuActions[menu.active]; if (a) runAction(a); }
      else if (e.key === "Escape" || (mod && e.key === ".")) { e.preventDefault(); e.stopPropagation(); setMenu({ open: false, active: 0 }); }
      return;
    }
    const last = rows.length - 1;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, last)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "PageDown") { e.preventDefault(); setActive((a) => Math.min(a + 5, last)); }
    else if (e.key === "PageUp") { e.preventDefault(); setActive((a) => Math.max(a - 5, 0)); }
    else if (e.key === "Tab" && !e.shiftKey && suggestions.length) {
      e.preventDefault();
      setQ((current?.kind === "suggest" ? current.s : suggestions[0]!).query);
    }
    else if (mod && e.key === ".") { e.preventDefault(); openMenu(); }
    else if (mod && e.key.toLowerCase() === "s" && searching) { e.preventDefault(); toggleSaved(); }
    else if (e.key === "Delete" && current?.kind === "saved") { e.preventDefault(); removeSearch(current.query); say("Removed from saved searches"); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (!current) return;
      if (current.kind === "link" && e.shiftKey) { openMenu(); return; }
      if (current.kind === "link" && mod) { copy(current.item.dial.url, "Link copied"); return; }
      runRow(current);
    }
    else if (/^Digit[1-9]$/.test(e.code) && (digitMod === "Ctrl" ? mod : e.altKey) && !e.shiftKey) {
      const target = linkList[Number(e.code.slice(5)) - 1];
      if (target) { e.preventDefault(); openLink(target.item); }
    }
    else if (e.key === "Escape") {
      e.preventDefault();
      if (q) setQ("");
      else onEscape?.();
    }
  };

  // ---------------------------------------------------------------- render
  const hasQuery = q.trim().length > 0;
  const loading = searching && res.fetching;
  // A skeleton only while there is truly nothing to show yet (a one-letter search never waits on the server).
  const firstLoad = !rows.some((r) => r.kind === "link") && ((searching && res.pending) || (!searching && !commandMode && top.isLoading && !localTop.length));
  const showPreview = hasQuery && rows.length > 0;
  const filters = searching ? res.filters : [];
  const widen = searching ? res.widen : [];
  const resultCount = linkList.length;

  const status = notice
    ?? (offline ? "Offline: showing saved copy" : null)
    ?? (commandMode ? `${rows.length} command${rows.length === 1 ? "" : "s"}` : null)
    ?? (searching && res.pending ? (resultCount ? "Searching…" : null) : null)
    ?? (hasQuery && !commandMode && !res.pending ? `${resultCount} result${resultCount === 1 ? "" : "s"}` : null)
    ?? (standalone && shortcutLabel ? `${shortcutLabel} opens Cove anywhere` : "Search and jump");

  let idx = -1;
  return (
    <div
      className={cn(
        "relative flex w-full flex-col overflow-hidden rounded-[18px]",
        // Desktop window: fixed height and an opaque surface, so the OS window never
        // resizes while typing (no flicker) and nothing behind it shows through.
        standalone ? "h-[536px] border border-border bg-popover text-popover-foreground shadow-xl" : "max-h-[min(560px,80dvh)]",
      )}
      onKeyDown={onKey}
      data-testid="spotlight-panel"
    >
      <SearchBox
        inputRef={inputRef}
        value={q}
        onChange={setQ}
        placeholder={PLACEHOLDERS[ph]!}
        loading={loading}
        commandMode={commandMode}
        activeId={current ? `spotlight-row-${Math.min(active, rows.length - 1)}` : undefined}
      />
      <FilterChips
        filters={filters}
        text={res.fromServer ? res.text : ""}
        removeQuery={(f) => withoutFilter(q, f, widen)}
        onSet={(next) => { setQ(next); inputRef.current?.focus(); }}
      />

      <div className={cn("flex min-h-0 flex-1 border-t border-border/60", showPreview && "md:h-[400px]")}>
        <div
          ref={listRef}
          id="spotlight-list"
          role="listbox"
          aria-label="Results"
          className={cn("scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5 [scrollbar-gutter:stable]", showPreview && "md:w-[58%] md:flex-none")}
        >
          {sections.map((s) => (
            <Fragment key={s.id}>
              {s.rows.length > 0 && (
                <div className="flex items-center justify-between px-2.5 pb-1 pt-2.5 first:pt-1.5" role="presentation">
                  <span className="text-[11px] font-medium text-muted-foreground">{s.title}</span>
                  {s.id === "recent" && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void clearSearchHistory().then(() => qc.invalidateQueries({ queryKey: getListSearchHistoryQueryKey(HISTORY) }))}
                      className="text-[11px] text-muted-foreground hover:text-primary"
                      data-testid="button-clear-history"
                    >Clear</button>
                  )}
                </div>
              )}
              {s.rows.map((r) => {
                idx += 1;
                const i = idx;
                const base = { idx: i, active: i === active, onHover: () => setActive(i), onClick: () => { setActive(i); runRow(r); } };
                switch (r.kind) {
                  case "link":
                    return <ResultRow key={r.key} {...base} item={r.item} terms={terms} digit={digits && r.n < 9 ? r.n + 1 : null} />;
                  case "command":
                    return <SimpleRow key={r.key} {...base} icon={r.c.icon} label={r.c.label} hint={r.c.hint} testId={`spotlight-command-${r.c.id}`} />;
                  case "suggest":
                    return <SimpleRow key={r.key} {...base} icon={r.s.icon} label={r.s.label} hint={r.s.detail} mono="label" testId={`spotlight-suggest-${r.s.id}`} />;
                  case "recent":
                    return <SimpleRow key={r.key} {...base} icon="lucide:history" label={r.query} testId={`spotlight-recent-${r.j}`} />;
                  case "saved":
                    return <SimpleRow key={r.key} {...base} icon="lucide:bookmark" label={r.query} hint="Del to remove" testId={`spotlight-saved-${r.j}`} />;
                  case "save":
                    return <SimpleRow key={r.key} {...base} icon={r.saved ? "lucide:bookmark-minus" : "lucide:bookmark-plus"} label={r.saved ? "Remove from saved searches" : `Save search “${trimmedQ}”`} hint="Ctrl S" testId="spotlight-save-search" />;
                  case "try":
                    return <SimpleRow key={r.key} {...base} icon="lucide:lightbulb" label={r.label} hint={r.query} mono="hint" testId={`spotlight-try-${r.query}`} />;
                }
              })}
            </Fragment>
          ))}

          {noResults && (
            <div className="px-4 py-8 text-center" data-testid="text-spotlight-empty">
              <Icon icon="lucide:waves" className="mx-auto h-5 w-5 text-muted-foreground" />
              <p className="mt-2 text-[13px] text-muted-foreground">Nothing washed up for “{q.trim()}”.</p>
            </div>
          )}
          {commandMode && rows.length === 0 && (
            <p className="px-4 py-8 text-center text-[13px] text-muted-foreground">No commands match “{cmdText}”.</p>
          )}
          {widen.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 px-2.5 pb-2 pt-2" data-testid="spotlight-widen">
              <span className="text-[11px] text-muted-foreground">Widen this search:</span>
              {widen.map((w) => (
                <button
                  key={w.query}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setQ(w.query)}
                  className="rounded-md border border-primary/30 px-2 py-0.5 text-[11.5px] text-primary transition hover:bg-primary/10"
                  data-testid={`button-widen-${w.query}`}
                >{w.label}</button>
              ))}
            </div>
          )}
          {firstLoad && (
            <div className="space-y-1 p-1">{[0, 1, 2, 3].map((i) => <div key={i} className="shimmer h-11 rounded-lg bg-muted/60" />)}</div>
          )}
          {offline && <span className="sr-only" data-testid="text-spotlight-offline">Offline: showing saved copy</span>}
        </div>

        {showPreview && (
          <aside className="scroll-thin hidden min-h-0 w-[42%] overflow-y-auto border-l border-border/60 bg-muted/20 md:block" aria-label="Preview">
            {current?.kind === "link" ? <Preview item={current.item} terms={terms} />
              : current?.kind === "command" ? <RowHint icon={current.c.icon} title={current.c.label} body={`${current.c.hint}. Press Enter to run it.`} />
              : current?.kind === "suggest" ? <RowHint icon={current.s.icon} title={current.s.label} body={`Only show links matching this ${current.s.detail.toLowerCase()}. Press Tab or Enter to add it.`} />
              : current?.kind === "save" ? <RowHint icon="lucide:bookmark-plus" title={current.saved ? "Remove saved search" : "Save this search"} body="Saved searches appear at the top when Spotlight opens. Ctrl+S toggles it." />
              : current ? <RowHint icon="lucide:search" title={current.kind === "try" ? current.label : current.query} body="Press Enter to search for this." />
              : null}
          </aside>
        )}
      </div>

      <div className="flex h-9 shrink-0 items-center gap-3 border-t border-border/60 px-3 text-[11px] text-muted-foreground">
        <CoveMark size={16} />
        <span className="min-w-0 flex-1 truncate" aria-live="polite" data-testid="text-spotlight-status">{status}</span>
        <span className="hidden items-center gap-2.5 sm:flex">
          {current?.kind === "link" ? (
            <>
              <KeyHint keys={["↵"]} label="Open" />
              <KeyHint keys={["Ctrl", "↵"]} label="Copy link" />
              <KeyHint keys={["Ctrl", "."]} label="Actions" onClick={openMenu} />
            </>
          ) : current?.kind === "suggest" ? (
            <KeyHint keys={["Tab"]} label="Complete" />
          ) : current?.kind === "command" ? (
            <KeyHint keys={["↵"]} label="Run" />
          ) : current ? (
            <KeyHint keys={["↵"]} label="Search" />
          ) : null}
          {linkList.length > 1 && <KeyHint keys={[digitMod, "1–9"]} label="Open nth" />}
          <KeyHint keys={["Esc"]} label={q ? "Clear" : "Close"} />
        </span>
      </div>

      {menu.open && currentLink && (
        <ActionsMenu
          title={currentLink.dial.title || currentLink.dial.domain}
          actions={menuActions}
          active={menu.active}
          onHover={(i) => setMenu((m) => ({ ...m, active: i }))}
          onRun={runAction}
          onClose={() => setMenu({ open: false, active: 0 })}
        />
      )}
    </div>
  );
}

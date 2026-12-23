import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { Favicon } from "@/components/common";
import { useOpenDial } from "@/lib/cove";
import { rememberSelection, useSearch } from "@/lib/search/use-search";
import { cn } from "@/lib/utils";

const LIMIT = 8;

/** Home's search box: matches from every group drop down under it as you type. */
export function HomeSearch() {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [index, setIndex] = useState(0);
  const openDial = useOpenDial();
  const { items, noResults } = useSearch({ query, enabled: focused, limit: LIMIT });
  const open = focused && query.trim().length > 0 && (items.length > 0 || noResults);
  useEffect(() => setIndex(0), [query]);
  const selected = Math.min(index, Math.max(0, items.length - 1));

  const choose = (i: number) => {
    const d = items[i]?.dial;
    if (!d) return;
    rememberSelection(query, d.id);
    openDial(d);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      if (query) setQuery("");
      else e.currentTarget.blur();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length) setIndex((selected + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(selected);
    }
  };

  return (
    <div className="relative z-30">
      <div className="glass flex items-center gap-2 rounded-full px-3.5 py-2 focus-within:ring-2 focus-within:ring-ring">
        <Icon icon="lucide:search" className="h-4 w-4 text-muted-foreground" />
        <input
          id="page-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
          placeholder="Search all bookmarks"
          autoComplete="off"
          role="combobox"
          aria-label="Search all bookmarks"
          aria-expanded={open}
          aria-controls="home-search-matches"
          aria-activedescendant={open && items.length ? `home-search-${selected}` : undefined}
          className="w-32 bg-transparent text-sm outline-none placeholder:text-muted-foreground md:w-40"
          data-testid="input-home-search"
        />
        <kbd className="rounded border px-1 font-mono text-[10px] text-muted-foreground">/</kbd>
      </div>
      {open && (
        // Keeps the focus in the box while a match is clicked.
        <div onMouseDown={(e) => e.preventDefault()} className="absolute left-0 top-full mt-2 w-[min(28rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-popover p-1 text-popover-foreground shadow-2xl md:left-auto md:right-0">
          {items.length === 0 ? (
            <div className="px-3 py-2.5 text-sm text-muted-foreground" data-testid="text-home-search-empty">No bookmarks match “{query.trim()}”</div>
          ) : (
            <ul id="home-search-matches" role="listbox" aria-label="Matching bookmarks">
              {items.map(({ dial: d }, i) => (
                <li
                  key={d.id}
                  id={`home-search-${i}`}
                  role="option"
                  aria-selected={i === selected}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => choose(i)}
                  className={cn("flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2", i === selected && "bg-muted")}
                >
                  <Favicon url={d.faviconUrl} domain={d.domain} className="h-4 w-4 shrink-0 rounded" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{d.title}</div>
                    <div className="truncate text-xs text-muted-foreground">{d.domain}{d.groupName ? ` · ${d.groupName}` : ""}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

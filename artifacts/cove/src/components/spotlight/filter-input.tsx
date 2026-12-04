import type { RefObject } from "react";
import { Icon } from "@iconify/react";
import type { SearchFilter } from "@workspace/api-client-react";

/** The search field. Accessibility wiring (combobox → listbox) is passed in by the panel. */
export function SearchBox({
  inputRef, value, onChange, onBlur, placeholder, loading, commandMode, activeId,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  placeholder: string;
  loading: boolean;
  commandMode: boolean;
  activeId?: string;
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <Icon icon={commandMode ? "lucide:chevron-right" : "lucide:search"} className="h-[18px] w-[18px] shrink-0 text-muted-foreground" />
      <input
        ref={inputRef}
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        role="combobox"
        aria-expanded
        aria-controls="spotlight-list"
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        aria-label="Search your links or type > for commands"
        className="min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-muted-foreground/60"
        data-testid="input-spotlight"
      />
      {loading && <Icon icon="lucide:loader-circle" className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />}
      {value && (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChange("")}
          className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
          aria-label="Clear search"
          data-testid="button-spotlight-clear"
        >
          <Icon icon="lucide:x" className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/** What the server understood from the query, as removable chips. */
export function FilterChips({
  filters, text, removeQuery, onSet,
}: {
  filters: SearchFilter[];
  text: string;
  removeQuery: (f: SearchFilter) => string | null;
  onSet: (q: string) => void;
}) {
  if (!filters.length) return null;
  return (
    <div className="-mt-1 flex flex-wrap items-center gap-1.5 px-4 pb-2.5">
      {filters.map((f) => {
        const next = removeQuery(f);
        return (
          <span
            key={`${f.key}-${f.value}`}
            className="inline-flex items-center gap-1 rounded-md bg-primary/10 py-0.5 pl-2 pr-1 text-[11.5px] font-medium text-primary"
            data-testid={`chip-filter-${f.key}`}
          >
            {f.label}
            {next !== null ? (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onSet(next)}
                className="grid h-4 w-4 place-items-center rounded hover:bg-primary/15"
                aria-label={`Remove ${f.label}`}
                data-testid={`button-remove-filter-${f.key}`}
              >
                <Icon icon="lucide:x" className="h-3 w-3" />
              </button>
            ) : <span className="w-1" />}
          </span>
        );
      })}
      {text && <span className="text-[11.5px] text-muted-foreground">+ “{text}”</span>}
    </div>
  );
}

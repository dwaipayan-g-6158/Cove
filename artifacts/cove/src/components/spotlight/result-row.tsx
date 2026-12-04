import { Icon } from "@iconify/react";
import type { Dial, SearchPassage } from "@workspace/api-client-react";
import { Favicon } from "@/components/common";
import { cn } from "@/lib/utils";
import { highlightParts, rowReason } from "./model";

export type DialItem = { dial: Dial; matchedOn?: string[]; passage?: SearchPassage | null; searchPinned?: boolean };

export function Highlight({ text, terms }: { text: string; terms: string }) {
  return (
    <>
      {highlightParts(text, terms).map((p, i) =>
        p.hit ? <mark key={i} className="rounded-[3px] bg-primary/15 px-px text-foreground">{p.text}</mark> : <span key={i}>{p.text}</span>,
      )}
    </>
  );
}

type RowBase = { idx: number; active: boolean; onHover: () => void; onClick: () => void };

function rowProps({ idx, active, onHover, onClick }: RowBase) {
  return {
    id: `spotlight-row-${idx}`,
    role: "option" as const,
    "aria-selected": active,
    "data-idx": idx,
    onMouseMove: onHover,
    // Keep the caret in the search box.
    onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
    onClick,
    className: cn(
      "flex h-11 w-full cursor-pointer select-none items-center gap-3 rounded-lg px-2.5 text-left transition-colors duration-75",
      active ? "bg-primary/10 text-foreground" : "hover:bg-muted/50",
    ),
  };
}

function EnterMark({ active }: { active: boolean }) {
  return <Icon icon="lucide:corner-down-left" className={cn("h-3.5 w-3.5 shrink-0 text-primary", !active && "invisible")} aria-hidden />;
}

/** One saved link: icon, title, then site and group in muted text. Details live in the preview. */
export function ResultRow({ item, terms, digit, ...base }: RowBase & { item: DialItem; terms: string; digit?: number | null }) {
  const d = item.dial;
  const reason = rowReason(item.matchedOn);
  const where = d.groupName ?? (d.inbox ? "Inbox" : null);
  return (
    <div {...rowProps(base)} data-testid={`spotlight-result-${d.id}`}>
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-border/60 bg-card/80">
        <Favicon url={d.faviconUrl} domain={d.domain} className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1 truncate text-[13.5px]">
        <span className="font-medium"><Highlight text={d.title || d.domain} terms={terms} /></span>
        <span className="ml-2 text-[12px] text-muted-foreground">{d.domain}{where ? ` · ${where}` : ""}</span>
      </span>
      {digit != null ? (
        <kbd className="rounded border border-border/80 bg-card px-1.5 font-sans text-[10.5px] text-muted-foreground">{digit}</kbd>
      ) : (
        <>
          {item.searchPinned && <span title="Pinned to the top for this search" className="shrink-0 text-primary"><Icon icon="lucide:pin" className="h-3.5 w-3.5" /></span>}
          {reason && <span title={reason.tip} className="shrink-0 text-muted-foreground/70"><Icon icon={reason.icon} className="h-3.5 w-3.5" /></span>}
        </>
      )}
      <EnterMark active={base.active} />
    </div>
  );
}

/** Commands, filter completions, recent searches and examples. */
export function SimpleRow({
  icon, label, hint, testId, mono, ...base
}: RowBase & { icon: string; label: string; hint?: string; testId: string; mono?: "label" | "hint" }) {
  return (
    <div {...rowProps(base)} data-testid={testId}>
      <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-md", base.active ? "bg-primary/15 text-primary" : "bg-muted/70 text-muted-foreground")}>
        <Icon icon={icon} className="h-4 w-4" />
      </span>
      <span className={cn("min-w-0 flex-1 truncate text-[13.5px]", mono === "label" && "font-mono text-[12.5px]")}>{label}</span>
      {hint && <span className={cn("shrink-0 text-[11.5px] text-muted-foreground", mono === "hint" && "font-mono text-[11px]")}>{hint}</span>}
      <EnterMark active={base.active} />
    </div>
  );
}

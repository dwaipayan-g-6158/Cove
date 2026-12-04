import { Icon } from "@iconify/react";
import { cn } from "@/lib/utils";

export type SpotlightAction = {
  id: string;
  label: string;
  icon: string;
  keys?: string;
  danger?: boolean;
  testId?: string;
  run: () => void;
};

/**
 * The actions menu for the selected link (Ctrl+. or Shift+Enter). Keyboard handling lives
 * in the panel so the caret never leaves the search box.
 */
export function ActionsMenu({
  title, actions, active, onHover, onRun, onClose,
}: {
  title: string;
  actions: SpotlightAction[];
  active: number;
  onHover: (i: number) => void;
  onRun: (a: SpotlightAction) => void;
  onClose: () => void;
}) {
  return (
    <>
      <div className="absolute inset-0 z-10" onMouseDown={(e) => { e.preventDefault(); onClose(); }} aria-hidden />
      <div
        role="menu"
        aria-label={`Actions for ${title}`}
        className="scroll-thin absolute bottom-11 right-3 z-20 max-h-[calc(100%-4rem)] w-72 overflow-y-auto rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl animate-in fade-in-0 zoom-in-95 duration-100"
        data-testid="spotlight-actions"
      >
        <div className="truncate px-2.5 pb-1.5 pt-1 text-[11px] text-muted-foreground">{title}</div>
        {actions.map((a, i) => (
          <button
            key={a.id}
            type="button"
            role="menuitem"
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => onHover(i)}
            onClick={() => onRun(a)}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px]",
              i === active && "bg-primary/10",
              a.danger && "text-destructive",
            )}
            data-testid={a.testId ?? `spotlight-action-${a.id}`}
          >
            <Icon icon={a.icon} className="h-4 w-4 shrink-0 opacity-80" />
            <span className="min-w-0 flex-1 truncate">{a.label}</span>
            {a.keys && <kbd className="rounded border border-border/80 px-1 font-sans text-[10px] text-muted-foreground">{a.keys}</kbd>}
          </button>
        ))}
      </div>
    </>
  );
}

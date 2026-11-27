import { Fragment } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const GO_TO: Record<string, { href: string; label: string }> = {
  h: { href: "/home", label: "Home" },
  i: { href: "/inbox", label: "Inbox" },
  l: { href: "/library", label: "Library" },
  c: { href: "/collections", label: "Collections" },
  r: { href: "/rediscover", label: "Rediscover" },
  e: { href: "/health", label: "Health" },
  a: { href: "/assistant", label: "Assistant" },
  s: { href: "/settings", label: "Settings" },
};

const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl";

const SECTIONS: { title: string; rows: [string[], string][] }[] = [
  {
    title: "Anywhere",
    rows: [
      [[MOD, "K"], "Spotlight: search links, run commands, switch workspace"],
      [["/"], "Filter the current page"],
      [["?"], "Show this list"],
      [["Esc"], "Close a dialog or clear the filter"],
    ],
  },
  {
    title: "Go to (press G, then the letter)",
    rows: Object.entries(GO_TO).map(([k, v]) => [["G", k.toUpperCase()], v.label]),
  },
  {
    title: "Home",
    rows: [
      [["1", "–", "9"], "Open tile 1 to 9"],
      [["N"], "Save a new link"],
      [[MOD, "V"], "Paste a link to save it to the open group"],
      [["←", "↑", "→", "↓"], "Move between tiles; Enter opens"],
      [["Shift", "Click"], "Select several tiles"],
    ],
  },
];

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-lg rounded-3xl">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Keyboard shortcuts</DialogTitle>
          <DialogDescription>Shortcuts are paused while you type in a field.</DialogDescription>
        </DialogHeader>
        <div className="scroll-thin max-h-[65vh] space-y-5 overflow-y-auto pr-1">
          {SECTIONS.map((s) => (
            <div key={s.title}>
              <div className="eyebrow mb-2">{s.title}</div>
              <div className="space-y-1.5">
                {s.rows.map(([keys, label]) => (
                  <div key={label} className="flex items-center justify-between gap-4 text-sm">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {keys.map((k, i) => (
                        <Fragment key={i}>
                          {k === "–" ? <span className="text-xs text-muted-foreground">to</span> : <kbd className="min-w-[1.6rem] rounded-md border bg-card px-1.5 py-0.5 text-center font-mono text-[11px]">{k}</kbd>}
                        </Fragment>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

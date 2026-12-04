import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { SpotlightPanel, type SpotlightPanelProps } from "./spotlight/panel";

export { SpotlightPanel, type SpotlightPanelProps };

export function SpotlightDialog({
  open, onOpenChange, ...rest
}: { open: boolean; onOpenChange: (o: boolean) => void } & Omit<SpotlightPanelProps, "onOpened" | "onEscape" | "standalone">) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="glass-strong top-[14%] max-h-none max-w-[760px] translate-y-0 gap-0 overflow-visible rounded-[18px] p-0 duration-150 data-[state=closed]:slide-out-to-top-0 data-[state=open]:slide-in-from-top-0 motion-reduce:animate-none [&>button]:hidden"
        // The panel decides what Esc does: clear the text first, close when it's empty.
        onEscapeKeyDown={(e) => e.preventDefault()}
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">Spotlight</DialogTitle>
        {open && <SpotlightPanel onOpened={() => onOpenChange(false)} onEscape={() => onOpenChange(false)} {...rest} />}
      </DialogContent>
    </Dialog>
  );
}

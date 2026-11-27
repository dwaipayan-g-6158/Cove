import { useState } from "react";
import { Icon } from "@iconify/react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useCreateWorkspace, getListWorkspacesQueryKey } from "@workspace/api-client-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errMessage } from "@/lib/cove";
import { WORKSPACE_ICONS, useSwitchWorkspace, useWorkspaces } from "@/lib/workspaces";
import { cn } from "@/lib/utils";

export function NewWorkspaceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const create = useCreateWorkspace();
  const [name, setName] = useState("");
  const [icon, setIcon] = useState(WORKSPACE_ICONS[1]!);
  const submit = () => {
    if (!name.trim()) return;
    create.mutate({ data: { name: name.trim(), icon } }, {
      onSuccess: (list) => {
        qc.setQueryData(getListWorkspacesQueryKey(), list);
        localStorage.removeItem("cove.activeGroup");
        void qc.invalidateQueries({ predicate: (x) => x.queryKey[0] !== getListWorkspacesQueryKey()[0] });
        toast.success(`${name.trim()} is ready`, { description: "It starts with one empty group called Home." });
        setName("");
        onOpenChange(false);
      },
      onError: (e) => toast.error(errMessage(e)),
    });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-sm rounded-3xl">
        <DialogHeader>
          <DialogTitle className="font-display">New workspace</DialogTitle>
          <DialogDescription>A separate set of groups and its own wallpaper, for example Work and Personal. Your Library stays shared.</DialogDescription>
        </DialogHeader>
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} placeholder="Work" maxLength={60} data-testid="input-workspace-name" />
        <div className="grid grid-cols-6 gap-1.5">
          {WORKSPACE_ICONS.map((i) => (
            <button key={i} onClick={() => setIcon(i)} className={cn("flex h-9 items-center justify-center rounded-lg border transition hover:border-primary/50", icon === i && "border-primary bg-primary/10 text-primary")} aria-label={i.split(":")[1]}>
              <Icon icon={i} className="h-4 w-4" />
            </button>
          ))}
        </div>
        <DialogFooter><Button onClick={submit} disabled={!name.trim() || create.isPending} data-testid="button-create-workspace">Create</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function WorkspaceSwitcher({ onNav }: { onNav?: () => void }) {
  const { items, active, isLoading } = useWorkspaces();
  const switchTo = useSwitchWorkspace();
  const [, setLoc] = useLocation();
  const [creating, setCreating] = useState(false);
  if (isLoading || !active) return <div className="shimmer mb-3 h-10 rounded-xl bg-muted" />;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className="mb-3 flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition hover:bg-card/70" data-testid="button-workspace-switcher">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg text-white" style={{ background: active.color ?? "hsl(var(--primary))" }}>
            <Icon icon={active.icon ?? "lucide:house"} className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Workspace</span>
            <span className="block truncate text-[13px] font-medium" data-testid="text-active-workspace">{active.name}</span>
          </span>
          <Icon icon="lucide:chevrons-up-down" className="h-4 w-4 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="glass-strong w-56 rounded-xl">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Switch workspace</DropdownMenuLabel>
          {items.map((w, i) => (
            <DropdownMenuItem key={w.id} onClick={() => w.id !== active.id && switchTo(w)} data-testid={`menu-workspace-${w.id}`}>
              <Icon icon={w.icon ?? "lucide:house"} />
              <span className="flex-1 truncate">{w.name}</span>
              {w.id === active.id ? <Icon icon="lucide:check" className="text-primary" /> : i < 9 && <span className="font-mono text-[10px] text-muted-foreground">{w.groupCount} groups</span>}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setCreating(true)} data-testid="menu-new-workspace"><Icon icon="lucide:plus" />New workspace</DropdownMenuItem>
          <DropdownMenuItem onClick={() => { setLoc("/settings#workspaces"); onNav?.(); }} data-testid="menu-manage-workspaces"><Icon icon="lucide:settings-2" />Wallpaper & schedule</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <NewWorkspaceDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}

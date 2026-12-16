import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  useCreateGroup, useUpdateGroup, useSetGroupPassword, useUnlockGroup, useSetGroupSharing, getListGroupsQueryKey, type Group,
} from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { BASE, GROUP_ICONS, SWATCHES, copyText, errMessage, errStatus, invalidateLibrary, unlockKey } from "@/lib/cove";
import { cn } from "@/lib/utils";
import { resetOfflineCopy } from "@/lib/query-client";

export function IconColorPicker({ icon, color, onIcon, onColor }: { icon: string; color: string; onIcon: (s: string) => void; onColor: (s: string) => void }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {SWATCHES.map((c) => (
          <button key={c} type="button" onClick={() => onColor(c)} className={cn("h-7 w-7 rounded-full ring-offset-2 ring-offset-card transition hover:scale-110", color === c && "ring-2 ring-foreground/60")} style={{ background: c }} data-testid={`swatch-${c}`} />
        ))}
      </div>
      <div className="grid grid-cols-8 gap-1.5">
        {GROUP_ICONS.map((i) => (
          <button key={i} type="button" onClick={() => onIcon(i)} className={cn("flex aspect-square items-center justify-center rounded-lg transition hover:bg-muted", icon === i && "bg-primary/12 text-primary ring-1 ring-primary/30")} data-testid={`icon-${i}`}>
            <Icon icon={i} className="h-4 w-4" />
          </button>
        ))}
      </div>
    </div>
  );
}

export function GroupDialog({ open, onOpenChange, group, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; group?: Group | null; onCreated?: (g: Group) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [icon, setIcon] = useState(GROUP_ICONS[0]);
  const [color, setColor] = useState(SWATCHES[0]);
  const create = useCreateGroup();
  const update = useUpdateGroup();
  useEffect(() => {
    if (open) { setName(group?.name ?? ""); setIcon(group?.icon ?? GROUP_ICONS[0]); setColor(group?.color ?? SWATCHES[0]); }
  }, [open, group]);
  const done = () => { qc.invalidateQueries({ queryKey: getListGroupsQueryKey() }); onOpenChange(false); };
  const submit = () => {
    if (!name.trim()) return;
    if (group) update.mutate({ id: group.id, data: { name: name.trim(), icon, color } }, { onSuccess: () => { toast.success("Group updated"); done(); }, onError: (e) => toast.error(errMessage(e)) });
    else create.mutate({ data: { name: name.trim(), icon, color } }, { onSuccess: (g) => { toast.success(`“${g.name}” is ready`); done(); onCreated?.(g); }, onError: (e) => toast.error(errMessage(e)) });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-md rounded-3xl">
        <DialogHeader><DialogTitle className="font-display text-xl">{group ? "Edit group" : "New group"}</DialogTitle></DialogHeader>
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white" style={{ background: color }}><Icon icon={icon} className="h-5 w-5" /></div>
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} placeholder="Work, Reading, Weekend…" maxLength={80} data-testid="input-group-name" />
        </div>
        <IconColorPicker icon={icon} color={color} onIcon={setIcon} onColor={setColor} />
        <DialogFooter><Button onClick={submit} disabled={!name.trim() || create.isPending || update.isPending} data-testid="button-save-group">{group ? "Save" : "Create group"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PasswordDialog({ group, onOpenChange }: { group: Group | null; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const [pw, setPw] = useState("");
  const [cur, setCur] = useState("");
  const m = useSetGroupPassword();
  useEffect(() => { setPw(""); setCur(""); }, [group]);
  if (!group) return null;
  const run = (password: string | null) => m.mutate({ id: group.id, data: { password, currentPassword: cur || undefined } }, {
    onSuccess: () => {
      sessionStorage.removeItem(unlockKey(group.id));
      toast.success(password ? "Group locked with a password" : "Password removed");
      void resetOfflineCopy();
      invalidateLibrary(qc); onOpenChange(false);
    },
    onError: (e) => toast.error(errStatus(e) === 403 || errStatus(e) === 401 ? "Current password is incorrect" : errMessage(e)),
  });
  return (
    <Dialog open={!!group} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-sm rounded-3xl">
        <DialogHeader>
          <DialogTitle className="font-display">{group.isLocked ? "Change protection" : "Lock this group"}</DialogTitle>
          <DialogDescription>Links in “{group.name}” stay hidden until the password is entered on this session.</DialogDescription>
        </DialogHeader>
        {group.isLocked && <div className="space-y-1"><Label>Current password</Label><Input type="password" value={cur} onChange={(e) => setCur(e.target.value)} data-testid="input-current-password" /></div>}
        <div className="space-y-1"><Label>{group.isLocked ? "New password" : "Password"}</Label><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} data-testid="input-new-password" /></div>
        <DialogFooter className="gap-2">
          {group.isLocked && <Button variant="ghost" className="text-destructive" onClick={() => run(null)} disabled={m.isPending} data-testid="button-remove-password">Remove password</Button>}
          <Button onClick={() => run(pw)} disabled={pw.length < 1 || m.isPending} data-testid="button-set-password"><Icon icon="lucide:lock" />{group.isLocked ? "Update" : "Lock"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function UnlockPanel({ group, onUnlocked }: { group: Group; onUnlocked: () => void }) {
  const [pw, setPw] = useState("");
  const [shake, setShake] = useState(0);
  const m = useUnlockGroup();
  const go = () => m.mutate({ id: group.id, data: { password: pw } }, {
    onSuccess: (r) => { sessionStorage.setItem(unlockKey(group.id), r.token); setPw(""); onUnlocked(); },
    onError: () => { setShake((s) => s + 1); toast.error("That's not it"); },
  });
  return (
    <div className="glass mx-auto mt-10 max-w-sm rounded-3xl p-8 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/12 text-primary"><Icon icon="lucide:lock-keyhole" className="h-6 w-6" /></div>
      <h3 className="font-display text-xl font-semibold">“{group.name}” is locked</h3>
      <p className="mt-1 text-sm text-muted-foreground">{group.dialCount} links are tucked away here.</p>
      <div key={shake} className={cn("mt-5 flex gap-2", shake > 0 && "animate-[shake_.35s]")} style={{ animation: shake ? "shake .35s" : undefined }}>
        <Input type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} placeholder="Password" data-testid="input-unlock-password" />
        <Button onClick={go} disabled={!pw || m.isPending} data-testid="button-unlock">Unlock</Button>
      </div>
      <style>{"@keyframes shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-6px)}75%{transform:translateX(6px)}}"}</style>
    </div>
  );
}

export function ShareDialog({ group, onOpenChange }: { group: Group | null; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const m = useSetGroupSharing();
  const [g, setG] = useState<Group | null>(group);
  useEffect(() => setG(group), [group]);
  if (!g) return null;
  const link = g.shareSlug ? `${window.location.origin}${BASE}/s/${g.shareSlug}` : "";
  const toggle = (enabled: boolean) => m.mutate({ id: g.id, data: { enabled } }, {
    onSuccess: (ng) => { setG(ng); qc.invalidateQueries({ queryKey: getListGroupsQueryKey() }); toast.success(enabled ? "Public link is live" : "Sharing turned off"); },
    onError: (e) => toast.error(errMessage(e)),
  });
  return (
    <Dialog open={!!group} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-md rounded-3xl">
        <DialogHeader>
          <DialogTitle className="font-display">Share “{g.name}”</DialogTitle>
          <DialogDescription>Anyone with the link sees a read-only page of these links. No sign-in needed.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between rounded-2xl bg-muted/60 p-4">
          <div><div className="text-sm font-medium">Public link</div><div className="text-xs text-muted-foreground">{g.shareEnabled ? "On" : "Off"}</div></div>
          <Switch checked={g.shareEnabled} onCheckedChange={toggle} disabled={m.isPending} data-testid="switch-share" />
        </div>
        {g.shareEnabled && link && (
          <div className="flex gap-2">
            <Input readOnly value={link} className="font-mono text-xs" data-testid="input-share-link" />
            <Button variant="outline" onClick={() => { copyText(link); toast.success("Link copied"); }} data-testid="button-copy-share"><Icon icon="lucide:copy" /></Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

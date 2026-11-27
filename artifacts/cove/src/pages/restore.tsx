import { useState } from "react";
import { Icon } from "@iconify/react";
import { motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  useListRestorePoints, getListRestorePointsQueryKey, useCreateRestorePoint, useGetRestorePoint, getGetRestorePointQueryKey,
  useDeleteRestorePoint, useRestoreFromPoint, type RestorePoint,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Confirm, EmptyState, ErrorState, PageHeader, Pill, RowSkeletons } from "@/components/common";
import { ago, bytes, errMessage, invalidateLibrary } from "@/lib/cove";

const KIND: Record<string, { label: string; icon: string; cls: string }> = {
  manual: { label: "Manual", icon: "lucide:bookmark", cls: "bg-primary/12 text-primary" },
  auto: { label: "Automatic", icon: "lucide:clock", cls: "bg-muted text-muted-foreground" },
  pre_import: { label: "Before import", icon: "lucide:arrow-down-to-line", cls: "bg-dawn/14 text-dawn" },
  pre_restore: { label: "Safety net", icon: "lucide:life-buoy", cls: "bg-kelp/12 text-kelp" },
};

function Detail({ id, onClose }: { id: number | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { data, isLoading } = useGetRestorePoint(id ?? 0, { query: { enabled: !!id, queryKey: getGetRestorePointQueryKey(id ?? 0) } });
  const restore = useRestoreFromPoint();
  const [confirm, setConfirm] = useState(false);
  const doRestore = () => id && restore.mutate({ id }, {
    onSuccess: (r) => {
      toast.success("Your cove is back to that moment", { description: `${r.counts.dials} links, ${r.counts.groups} groups. A safety point was saved first.` });
      invalidateLibrary(qc); qc.invalidateQueries({ queryKey: getListRestorePointsQueryKey() }); onClose();
    },
    onError: (e) => toast.error(errMessage(e)),
  });
  const rows: [string, "groups" | "dials" | "collections" | "tags"][] = [["Groups", "groups"], ["Links", "dials"], ["Collections", "collections"], ["Tags", "tags"]];
  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="glass-strong max-w-lg rounded-3xl">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">{data?.restorePoint.name ?? "Restore point"}</DialogTitle>
          <DialogDescription>{data ? `Taken ${ago(data.restorePoint.createdAt)}${data.restorePoint.note ? ` · ${data.restorePoint.note}` : ""}` : " "}</DialogDescription>
        </DialogHeader>
        {isLoading || !data ? <RowSkeletons n={4} /> : (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl border">
              <div className="grid grid-cols-3 bg-muted/60 px-4 py-2 text-xs"><span className="eyebrow">What</span><span className="eyebrow">Now</span><span className="eyebrow">Snapshot</span></div>
              {rows.map(([l, k]) => (
                <div key={k} className="grid grid-cols-3 border-t px-4 py-2.5 text-sm">
                  <span>{l}</span><span className="font-mono">{data.current[k]}</span>
                  <span className="font-mono">{data.restorePoint.counts[k]} {data.restorePoint.counts[k] !== data.current[k] && <span className={data.restorePoint.counts[k] > data.current[k] ? "text-kelp" : "text-dawn"}>({data.restorePoint.counts[k] > data.current[k] ? "+" : ""}{data.restorePoint.counts[k] - data.current[k]})</span>}</span>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-kelp/10 p-4"><div className="font-display text-2xl font-semibold text-kelp">{data.dialsOnlyInSnapshot}</div><div className="text-xs text-muted-foreground">links come back</div></div>
              <div className="rounded-2xl bg-dawn/12 p-4"><div className="font-display text-2xl font-semibold text-dawn">{data.dialsOnlyInCurrent}</div><div className="text-xs text-muted-foreground">links added since would go</div></div>
            </div>
            {data.groupNames.length > 0 && <div className="flex flex-wrap gap-1">{data.groupNames.map((g) => <Pill key={g}>{g}</Pill>)}</div>}
          </div>
        )}
        <DialogFooter><Button onClick={() => setConfirm(true)} disabled={!data || restore.isPending} data-testid="button-restore"><Icon icon="lucide:history" />Restore this point</Button></DialogFooter>
        <Confirm open={confirm} onOpenChange={setConfirm} destructive={false} confirmLabel="Restore" title="Replace your cove with this snapshot?" body="Your current groups, links and collections will be replaced. Cove saves a safety restore point first, so you can always come back." onConfirm={doRestore} />
      </DialogContent>
    </Dialog>
  );
}

export default function RestorePage() {
  const qc = useQueryClient();
  const list = useListRestorePoints();
  const create = useCreateRestorePoint();
  const del = useDeleteRestorePoint();
  const [newOpen, setNewOpen] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [detail, setDetail] = useState<number | null>(null);
  const [delRp, setDelRp] = useState<RestorePoint | null>(null);

  const submit = () => create.mutate({ data: { name: name.trim(), note: note.trim() || undefined } }, {
    onSuccess: () => { toast.success("Restore point saved"); qc.invalidateQueries({ queryKey: getListRestorePointsQueryKey() }); setNewOpen(false); setName(""); setNote(""); },
    onError: (e) => toast.error(errMessage(e)),
  });

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow="Time and tide" title={<>Restore <span className="font-serif-i font-normal text-primary">points</span></>} sub="Snapshots of your whole cove. Cove also takes one automatically before imports and restores." actions={<Button onClick={() => setNewOpen(true)} data-testid="button-new-restore-point"><Icon icon="lucide:plus" />Save a point</Button>} />
      {list.isError ? <ErrorState onRetry={() => list.refetch()} /> : list.isLoading ? <RowSkeletons /> : list.data?.length === 0 ? (
        <EmptyState icon="lucide:life-buoy" title="No restore points yet" body="Save one before a big tidy-up. It takes a second." action={<Button onClick={() => setNewOpen(true)}>Save a point</Button>} />
      ) : (
        <div className="relative space-y-3 border-l-2 border-dashed border-border pl-6">
          {list.data?.map((rp, i) => {
            const k = KIND[rp.kind] ?? KIND.manual;
            return (
              <motion.div key={rp.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0, transition: { delay: i * 0.03 } }} className="glass group relative flex items-center gap-4 rounded-2xl p-4" data-testid={`restore-point-${rp.id}`}>
                <span className="absolute -left-[33px] flex h-4 w-4 items-center justify-center rounded-full bg-card ring-2 ring-primary/40" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{rp.name}</span><Pill className={k.cls} icon={k.icon}>{k.label}</Pill></div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{new Date(rp.createdAt).toLocaleString()} · {rp.counts.dials} links · {rp.counts.groups} groups · {rp.counts.collections} collections · {bytes(rp.sizeBytes)}</div>
                  {rp.note && <div className="mt-1 text-sm text-muted-foreground">{rp.note}</div>}
                </div>
                <Button size="sm" variant="outline" onClick={() => setDetail(rp.id)} data-testid={`button-preview-${rp.id}`}>Preview</Button>
                <Button size="icon" variant="ghost" className="text-destructive opacity-0 transition group-hover:opacity-100" onClick={() => setDelRp(rp)} data-testid={`button-delete-rp-${rp.id}`}><Icon icon="lucide:trash-2" /></Button>
              </motion.div>
            );
          })}
        </div>
      )}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="glass-strong max-w-md rounded-3xl">
          <DialogHeader><DialogTitle className="font-display">Save a restore point</DialogTitle></DialogHeader>
          <div className="space-y-1"><Label>Name</Label><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Before spring cleaning" maxLength={120} data-testid="input-rp-name" /></div>
          <div className="space-y-1"><Label>Note</Label><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} data-testid="input-rp-note" /></div>
          <DialogFooter><Button onClick={submit} disabled={!name.trim() || create.isPending} data-testid="button-save-rp">Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Detail id={detail} onClose={() => setDetail(null)} />
      <Confirm open={!!delRp} onOpenChange={(o) => !o && setDelRp(null)} title="Delete this restore point?" body={delRp?.name} onConfirm={() => delRp && del.mutate({ id: delRp.id }, { onSuccess: () => { toast.success("Deleted"); qc.invalidateQueries({ queryKey: getListRestorePointsQueryKey() }); } })} />
    </div>
  );
}

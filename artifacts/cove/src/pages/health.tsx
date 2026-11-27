import { useState } from "react";
import { Icon } from "@iconify/react";
import { motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  useGetHealthReport, getGetHealthReportQueryKey, useStartHealthCheck, useUpdateDial, useDeleteDial, type Dial, type HealthCounts,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Confirm, EmptyState, ErrorState, Favicon, HealthBadge, JobProgress, PageHeader, RowSkeletons, isJobActive, useJobPoll } from "@/components/common";
import { MoveDialog } from "@/components/dial-dialogs";
import { HEALTH_META, ago, errMessage, invalidateLibrary, useOpenDial } from "@/lib/cove";
import { cn } from "@/lib/utils";

function ScoreRing({ score }: { score: number }) {
  const r = 70, c = 2 * Math.PI * r;
  const tone = score >= 85 ? "hsl(var(--kelp))" : score >= 60 ? "hsl(var(--chart-4))" : "hsl(var(--destructive))";
  return (
    <div className="relative h-44 w-44">
      <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90">
        <circle cx="80" cy="80" r={r} fill="none" stroke="hsl(var(--muted))" strokeWidth="10" />
        <motion.circle cx="80" cy="80" r={r} fill="none" stroke={tone} strokeWidth="10" strokeLinecap="round" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - score / 100) }} transition={{ duration: 1.2, ease: [0.2, 0.8, 0.2, 1] }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-5xl font-semibold tabular-nums" data-testid="text-health-score">{Math.round(score)}</span>
        <span className="eyebrow">score</span>
      </div>
    </div>
  );
}

export default function HealthPage() {
  const qc = useQueryClient();
  const report = useGetHealthReport();
  const start = useStartHealthCheck();
  const update = useUpdateDial();
  const del = useDeleteDial();
  const openDial = useOpenDial();
  const [jobId, setJobId] = useState<number | null>(null);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState<string | null>(null);
  const [delDial, setDelDial] = useState<Dial | null>(null);
  const [moveIds, setMoveIds] = useState<number[] | null>(null);

  const activeId = jobId ?? (isJobActive(report.data?.activeJob) ? report.data!.activeJob!.id : null);
  const job = useJobPoll(activeId, (j) => {
    toast.success("Health check finished", { description: `${j.processed} links looked at` });
    qc.invalidateQueries({ queryKey: getGetHealthReportQueryKey() });
    invalidateLibrary(qc);
    setJobId(null);
  });

  const run = (dialIds?: number[]) => start.mutate({ data: dialIds ? { dialIds } : {} }, {
    onSuccess: (j) => { setJobId(j.id); setSel(new Set()); toast.message(dialIds ? `Checking ${dialIds.length} links` : "Checking your whole library"); },
    onError: (e) => toast.error(errMessage(e)),
  });
  const fixUrl = (d: Dial) => d.finalUrl && update.mutate({ id: d.id, data: { url: d.finalUrl } }, {
    onSuccess: () => { toast.success("Updated to the new address"); invalidateLibrary(qc); },
    onError: (e) => toast.error(errMessage(e)),
  });

  if (report.isError) return <ErrorState onRetry={() => report.refetch()} />;
  const r = report.data;
  const issues = (r?.issues ?? []).filter((d) => !filter || d.healthStatus === filter);
  const keys: (keyof HealthCounts)[] = ["ok", "redirected", "broken", "blocked", "unreadable", "timeout", "unchecked"];

  return (
    <div>
      <PageHeader
        eyebrow="Library health"
        title={<>Links <span className="font-serif-i font-normal text-primary">rot</span>. Cove tells you which.</>}
        sub="Pages move, vanish, or refuse to be read. Here is the honest state of everything you've saved."
        actions={<Button onClick={() => run()} disabled={start.isPending || !!(job && isJobActive(job))} data-testid="button-check-all"><Icon icon="lucide:heart-pulse" />Check everything</Button>}
      />
      {job && isJobActive(job) && <div className="mb-6"><JobProgress job={job} label="Checking links" /></div>}

      {report.isLoading || !r ? <div className="shimmer h-56 rounded-3xl bg-muted" /> : (
        <div className="glass mb-10 flex flex-col items-center gap-8 rounded-3xl p-6 md:flex-row md:p-8">
          <ScoreRing score={r.score} />
          <div className="flex-1">
            <p className="text-sm text-muted-foreground">{r.checked} of {r.total} links checked · last run {ago(r.lastRunAt)}</p>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
              {keys.map((k) => {
                const m = HEALTH_META[k];
                return (
                  <button key={k} onClick={() => setFilter(filter === k ? null : k)} className={cn("rounded-2xl border p-3 text-left transition hover:shadow-md", filter === k ? "border-primary bg-primary/5" : "border-border/60 bg-card/50")} data-testid={`count-${k}`}>
                    <Icon icon={m.icon} className={cn("h-4 w-4", m.tone.split(" ")[0])} />
                    <div className="mt-2 font-display text-2xl font-semibold tabular-nums">{r.counts[k]}</div>
                    <div className="text-[11px] text-muted-foreground">{m.label}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-display text-xl font-semibold">Needs a look {filter && <span className="text-muted-foreground">· {HEALTH_META[filter].label}</span>}</h2>
        {sel.size > 0 && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => run([...sel])} data-testid="button-check-selected"><Icon icon="lucide:refresh-cw" />Recheck {sel.size}</Button>
            <Button size="sm" variant="outline" onClick={() => setMoveIds([...sel])} data-testid="button-move-selected"><Icon icon="lucide:folder-input" />Move</Button>
          </div>
        )}
      </div>
      {report.isLoading ? <RowSkeletons /> : issues.length === 0 ? (
        <EmptyState icon="lucide:sailboat" title="Smooth sailing" body={r?.checked ? "Every checked link is answering. Nice harbor." : "Run a check to see how your links are doing."} />
      ) : (
        <div className="space-y-2">
          {issues.map((d, i) => (
            <motion.div key={d.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i * 0.02, 0.3) } }} className="glass flex flex-col gap-3 rounded-2xl p-4 md:flex-row md:items-center" data-testid={`issue-${d.id}`}>
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <Checkbox checked={sel.has(d.id)} onCheckedChange={() => setSel((s) => { const n = new Set(s); n.has(d.id) ? n.delete(d.id) : n.add(d.id); return n; })} className="mt-1" data-testid={`check-issue-${d.id}`} />
                <Favicon url={d.faviconUrl} domain={d.domain} className="mt-0.5 h-5 w-5" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => openDial(d)} className="truncate font-medium hover:text-primary">{d.title}</button>
                    <HealthBadge status={d.healthStatus} />
                    {d.httpStatus && <span className="font-mono text-[11px] text-muted-foreground">HTTP {d.httpStatus}</span>}
                  </div>
                  <p className="mt-0.5 text-sm text-muted-foreground">{d.healthNote ?? HEALTH_META[d.healthStatus]?.blurb}</p>
                  {d.finalUrl && d.finalUrl !== d.url && <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">now at {d.finalUrl}</p>}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap gap-1">
                {d.finalUrl && d.finalUrl !== d.url && <Button size="sm" variant="outline" onClick={() => fixUrl(d)} data-testid={`button-fix-url-${d.id}`}><Icon icon="lucide:wand-sparkles" />Use new URL</Button>}
                <Button size="sm" variant="ghost" onClick={() => run([d.id])} data-testid={`button-recheck-${d.id}`}><Icon icon="lucide:refresh-cw" /></Button>
                <Button size="sm" variant="ghost" onClick={() => setMoveIds([d.id])} data-testid={`button-move-${d.id}`}><Icon icon="lucide:folder-input" /></Button>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDelDial(d)} data-testid={`button-delete-${d.id}`}><Icon icon="lucide:trash-2" /></Button>
              </div>
            </motion.div>
          ))}
        </div>
      )}
      {moveIds && <MoveDialog ids={moveIds} open onOpenChange={(o) => !o && setMoveIds(null)} onDone={() => setSel(new Set())} />}
      <Confirm open={!!delDial} onOpenChange={(o) => !o && setDelDial(null)} title="Let this one go?" body={delDial?.title} onConfirm={() => delDial && del.mutate({ id: delDial.id }, { onSuccess: () => { toast.success("Deleted"); invalidateLibrary(qc); } })} />
    </div>
  );
}

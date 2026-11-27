import { useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";
import { motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { useGetJob, getGetJobQueryKey, type Job } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { HEALTH_META, BASE } from "@/lib/cove";

export function CoveMark({ className, size = 28 }: { className?: string; size?: number }) {
  return <img src={`${BASE}/logo.svg`} width={size} height={size} alt="Cove" className={cn("rounded-[30%]", className)} />;
}

export function Thumb({
  thumbnailUrl, faviconUrl, title, domain, pending, className,
}: {
  thumbnailUrl?: string | null; faviconUrl?: string | null; title: string; domain: string; pending?: boolean; className?: string;
}) {
  const [thumbOk, setThumbOk] = useState(true);
  const [favOk, setFavOk] = useState(true);
  const letter = (title || domain || "?").trim().charAt(0).toUpperCase();
  let hue = 0;
  for (const c of domain) hue = (hue * 31 + c.charCodeAt(0)) % 360;
  const showThumb = thumbnailUrl && thumbOk;
  return (
    <div
      className={cn("relative overflow-hidden bg-muted", className)}
      style={!showThumb ? { background: `linear-gradient(140deg, hsl(${hue} 45% 88%), hsl(${(hue + 40) % 360} 40% 80%))` } : undefined}
    >
      {showThumb ? (
        <img src={thumbnailUrl!} alt="" loading="lazy" onError={() => setThumbOk(false)} className="absolute inset-0 h-full w-full object-cover object-top" />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 dark:brightness-[.55]">
          {faviconUrl && favOk ? (
            <img src={faviconUrl} alt="" onError={() => setFavOk(false)} className="h-10 w-10 rounded-xl bg-white/70 p-1.5 shadow-sm" />
          ) : (
            <span className="font-display text-4xl font-semibold text-[hsl(204_42%_14%/.55)]">{letter}</span>
          )}
          {pending && (
            <span className="flex max-w-[85%] items-center gap-1 truncate rounded-full bg-white/55 px-2 py-0.5 text-[10px] font-medium text-[hsl(204_42%_14%/.7)]">
              <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[hsl(204_42%_14%/.5)]" />
              <span className="truncate">{domain}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function Favicon({ url, domain, className }: { url?: string | null; domain: string; className?: string }) {
  const [ok, setOk] = useState(true);
  if (url && ok) return <img src={url} alt="" onError={() => setOk(false)} className={cn("h-4 w-4 rounded-sm", className)} />;
  return (
    <span className={cn("flex h-4 w-4 items-center justify-center rounded-sm bg-primary/15 text-[9px] font-bold text-primary", className)}>
      {domain.charAt(0).toUpperCase()}
    </span>
  );
}

export function PageHeader({ eyebrow, title, sub, actions }: { eyebrow?: string; title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
        <h1 className="font-display text-3xl font-semibold md:text-[2.4rem] md:leading-[1.1]">{title}</h1>
        {sub && <p className="mt-2 max-w-2xl text-[15px] text-muted-foreground">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon, title, body, action, className }: { icon: string; title: string; body?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn("glass mx-auto flex max-w-md flex-col items-center rounded-3xl px-8 py-12 text-center", className)}
    >
      <div className="relative mb-5">
        <div className="absolute inset-0 -m-3 rounded-full bg-primary/10 blur-xl" />
        <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/15 to-dawn/20 text-primary">
          <Icon icon={icon} className="h-6 w-6" />
        </div>
      </div>
      <h3 className="font-display text-xl font-semibold">{title}</h3>
      {body && <p className="mt-2 text-sm text-muted-foreground">{body}</p>}
      {action && <div className="mt-6">{action}</div>}
    </motion.div>
  );
}

export function ErrorState({ onRetry, message }: { onRetry?: () => void; message?: string }) {
  return (
    <EmptyState
      icon="lucide:cloud-off"
      title="The tide went out"
      body={message ?? "We couldn't reach your library just now."}
      action={onRetry && <Button variant="outline" onClick={onRetry} data-testid="button-retry"><Icon icon="lucide:rotate-ccw" />Try again</Button>}
    />
  );
}

export function TileSkeletons({ n = 10 }: { n?: number }) {
  return (
    <>
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="space-y-2">
          <div className="shimmer aspect-[16/10] rounded-2xl bg-muted" />
          <div className="shimmer h-3 w-2/3 rounded bg-muted" />
        </div>
      ))}
    </>
  );
}

export function RowSkeletons({ n = 6 }: { n?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: n }).map((_, i) => <div key={i} className="shimmer h-14 rounded-xl bg-muted" />)}
    </div>
  );
}

export function Pill({ children, className, icon }: { children: ReactNode; className?: string; icon?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground", className)}>
      {icon && <Icon icon={icon} className="h-3 w-3" />}
      {children}
    </span>
  );
}

export function HealthBadge({ status }: { status: string }) {
  const m = HEALTH_META[status] ?? HEALTH_META.unchecked;
  return <Pill className={m.tone} icon={m.icon}>{m.label}</Pill>;
}

export function Confirm({
  open, onOpenChange, title, body, confirmLabel = "Delete", onConfirm, destructive = true,
}: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; body?: ReactNode; confirmLabel?: string; onConfirm: () => void; destructive?: boolean;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="glass-strong rounded-2xl">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-display">{title}</AlertDialogTitle>
          {body && <AlertDialogDescription asChild><div>{body}</div></AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="button-cancel-confirm">Cancel</AlertDialogCancel>
          <AlertDialogAction
            data-testid="button-confirm"
            onClick={onConfirm}
            className={destructive ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : ""}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export const isJobActive = (j?: Job | null) => !!j && (j.status === "queued" || j.status === "running");

/** Polls a job every 1.5s while active; calls onDone once when it finishes. */
export function useJobPoll(id: number | null | undefined, onDone?: (j: Job) => void) {
  const qc = useQueryClient();
  const q = useGetJob(id ?? 0, {
    query: {
      enabled: !!id,
      queryKey: getGetJobQueryKey(id ?? 0),
      refetchInterval: (query) => (isJobActive(query.state.data as Job | undefined) ? 1500 : false),
    },
  });
  const [doneFor, setDoneFor] = useState<number | null>(null);
  const job = q.data;
  if (job && id && !isJobActive(job) && doneFor !== id) {
    setDoneFor(id);
    queueMicrotask(() => {
      onDone?.(job);
      void qc.invalidateQueries({ queryKey: ["/api/jobs"] });
    });
  }
  return job;
}

export function JobProgress({ job, label }: { job: Job; label?: string }) {
  const pct = job.total > 0 ? Math.round((job.processed / job.total) * 100) : isJobActive(job) ? 8 : 100;
  return (
    <div className="glass rounded-2xl p-4" data-testid={`job-${job.id}`}>
      <div className="mb-2 flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 font-medium">
          <Icon icon={isJobActive(job) ? "lucide:loader-circle" : job.status === "failed" ? "lucide:circle-alert" : "lucide:circle-check"} className={cn("h-4 w-4", isJobActive(job) && "animate-spin text-primary", job.status === "done" && "text-kelp", job.status === "failed" && "text-destructive")} />
          {label ?? job.kind}
        </span>
        <span className="font-mono text-xs text-muted-foreground">{job.processed}/{job.total || "?"}{job.failed ? ` · ${job.failed} failed` : ""}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <motion.div className="h-full origin-left rounded-full bg-gradient-to-r from-primary to-dawn" initial={{ scaleX: 0 }} animate={{ scaleX: pct / 100 }} transition={{ type: "spring", stiffness: 80, damping: 20 }} />
      </div>
      {job.message && <p className="mt-2 text-xs text-muted-foreground">{job.message}</p>}
    </div>
  );
}

export function StatCard({ label, value, icon, tone }: { label: string; value: ReactNode; icon: string; tone?: string }) {
  return (
    <div className="glass rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <span className="eyebrow">{label}</span>
        <Icon icon={icon} className={cn("h-4 w-4 text-muted-foreground", tone)} />
      </div>
      <div className="mt-2 font-display text-2xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

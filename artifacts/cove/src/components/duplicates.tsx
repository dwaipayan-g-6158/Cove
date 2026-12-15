import { useState } from "react";
import { Icon } from "@iconify/react";
import { motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useListDuplicates, getListDuplicatesQueryKey, useMergeDials, type Dial, type DuplicateSet } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Favicon, RowSkeletons } from "@/components/common";
import { ago, errMessage, invalidateLibrary } from "@/lib/cove";
import { cn } from "@/lib/utils";

/** The copy worth keeping: pinned first, then the most visited, then the oldest. */
function bestOf(dials: Dial[]): Dial {
  return [...dials].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.visitCount - a.visitCount || +new Date(a.createdAt) - +new Date(b.createdAt))[0]!;
}

function DuplicateCard({ set, onMerge, busy }: { set: DuplicateSet; onMerge: (keep: Dial, set: DuplicateSet) => void; busy: boolean }) {
  const [keepId, setKeepId] = useState(() => bestOf(set.dials).id);
  const keep = set.dials.find((d) => d.id === keepId) ?? set.dials[0]!;
  return (
    <motion.div layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }} className="glass min-w-0 rounded-2xl p-4" data-testid={`duplicate-set-${keep.id}`}>
      <div className="mb-3 flex items-center gap-2">
        <Favicon url={keep.faviconUrl} domain={keep.domain} className="h-4 w-4" />
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{set.key}</span>
        <Button size="sm" className="shrink-0" onClick={() => onMerge(keep, set)} disabled={busy} data-testid={`button-merge-${keep.id}`}>
          <Icon icon={busy ? "lucide:loader-circle" : "lucide:merge"} className={busy ? "animate-spin" : ""} />Merge {set.dials.length} into one
        </Button>
      </div>
      <div className="space-y-1.5">
        {set.dials.map((d) => (
          <label key={d.id} className={cn("flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm transition", d.id === keepId ? "border-primary/60 bg-primary/5" : "border-transparent hover:bg-muted/50")}>
            <input type="radio" name={`keep-${set.key}`} checked={d.id === keepId} onChange={() => setKeepId(d.id)} className="accent-[hsl(var(--primary))]" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{d.title}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {d.groupName ?? (d.inbox ? "Inbox" : "Library only")} · {d.visitCount} visits · saved {ago(d.createdAt)}{d.tags.length ? ` · ${d.tags.length} tags` : ""}
              </span>
            </span>
            {d.id === keepId && <span className="shrink-0 text-[11px] font-medium text-primary">Keep</span>}
          </label>
        ))}
      </div>
    </motion.div>
  );
}

/** Same link saved more than once. Merging keeps one copy and folds in the others' tags, notes, visits and collections. */
export function DuplicatesSection() {
  const qc = useQueryClient();
  const q = useListDuplicates();
  const merge = useMergeDials();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const mergeSet = (keep: Dial, set: DuplicateSet, quiet = false) =>
    new Promise<void>((resolve) => {
      setBusyKey(set.key);
      merge.mutate({ data: { keepId: keep.id, mergeIds: set.dials.filter((d) => d.id !== keep.id).map((d) => d.id) } }, {
        onSuccess: () => { if (!quiet) toast.success("Merged", { description: `Kept “${keep.title}” with everything combined.` }); },
        onError: (e) => toast.error(errMessage(e, "Couldn't merge those")),
        onSettled: () => { setBusyKey(null); resolve(); },
      });
    });
  const refresh = () => { void qc.invalidateQueries({ queryKey: getListDuplicatesQueryKey() }); invalidateLibrary(qc); };
  const mergeAll = async () => {
    const sets = q.data?.sets ?? [];
    for (const s of sets) await mergeSet(bestOf(s.dials), s, true);
    toast.success(`Merged ${sets.length} sets`, { description: `${q.data?.extraCount ?? 0} extra copies removed.` });
    refresh();
  };

  const sets = q.data?.sets ?? [];
  return (
    <section className="mt-12" id="duplicates">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-semibold">Saved twice</h2>
          <p className="text-sm text-muted-foreground">Same page, saved more than once. Merging keeps one and combines tags, notes, visits and collections.</p>
        </div>
        {sets.length > 1 && (
          <Button variant="outline" onClick={mergeAll} disabled={!!busyKey} data-testid="button-merge-all">
            <Icon icon="lucide:merge" />Merge all {sets.length}
          </Button>
        )}
      </div>
      {q.isLoading ? <RowSkeletons n={2} /> : q.isError ? (
        <ErrorState message="The duplicate check didn't load." onRetry={() => q.refetch()} />
      ) : sets.length === 0 ? (
        <EmptyState icon="lucide:copy-check" title="No duplicates" body="Every link in your cove is saved once." />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {sets.map((s) => <DuplicateCard key={s.key} set={s} busy={busyKey === s.key} onMerge={(k, set) => void mergeSet(k, set).then(refresh)} />)}
        </div>
      )}
    </section>
  );
}

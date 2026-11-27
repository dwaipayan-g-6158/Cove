import { useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  usePreviewImport, useRunImport, useExportLibrary, getExportLibraryQueryKey, useListJobs, type ImportPreview, type ImportResult,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { JobProgress, PageHeader, Pill, RowSkeletons, StatCard, isJobActive, useJobPoll } from "@/components/common";
import { ago, errMessage, invalidateLibrary } from "@/lib/cove";
import { cn } from "@/lib/utils";
import { IMPORT_ACCEPT, readImportFile, type ImportPayload } from "@/lib/import-file";

export default function ImportPage() {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [fileName, setFileName] = useState("");
  const [parsed, setParsed] = useState<ImportPayload | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [checkLinks, setCheckLinks] = useState(true);
  const [skipDup, setSkipDup] = useState(true);
  const [result, setResult] = useState<ImportResult | null>(null);
  const previewM = usePreviewImport();
  const runM = useRunImport();
  const exp = useExportLibrary({ query: { enabled: false, queryKey: getExportLibraryQueryKey() } });
  const jobs = useListJobs();
  const job = useJobPoll(result?.job.id, () => { toast.success("Import finished", { description: "Pictures and tags are all in." }); invalidateLibrary(qc); });

  const readFile = async (f: File) => {
    setFileName(f.name); setPreview(null); setResult(null);
    try {
      const payload = await readImportFile(f);
      setParsed(payload);
      previewM.mutate({ data: payload }, { onSuccess: setPreview, onError: (e) => toast.error(errMessage(e, "That file doesn't look like a Speed Dial 2, Cove or browser bookmarks export")) });
    } catch (e) {
      toast.error(errMessage(e));
      setParsed(null);
    }
  };
  const run = () => parsed && runM.mutate({ data: { ...parsed, checkLinks, skipDuplicates: skipDup } }, {
    onSuccess: (r) => { setResult(r); toast.success(`${r.dialsCreated} links imported`, { description: `${r.groupsCreated} groups · safety restore point saved` }); invalidateLibrary(qc); },
    onError: (e) => toast.error(errMessage(e)),
  });
  const doExport = async () => {
    const r = await exp.refetch();
    if (!r.data) { toast.error("Export failed"); return; }
    const blob = new Blob([JSON.stringify(r.data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `cove-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast.success("Your library is downloaded");
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow="Bring it all aboard" title={<>Import & <span className="font-serif-i font-normal text-primary">export</span></>} sub="Move in from Speed Dial 2, Chrome, Edge, Firefox or another Cove in one go. Your groups come along; pictures, tags and link checks follow in the background." actions={<Button variant="outline" className="glass" onClick={doExport} disabled={exp.isFetching} data-testid="button-export"><Icon icon={exp.isFetching ? "lucide:loader-circle" : "lucide:download"} className={exp.isFetching ? "animate-spin" : ""} />Export my library</Button>} />

      <motion.div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) readFile(f); }}
        onClick={() => fileRef.current?.click()}
        animate={{ scale: drag ? 1.01 : 1 }}
        className={cn("glass flex cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed px-6 py-14 text-center transition-colors", drag ? "border-primary bg-primary/5" : "border-border/80 hover:border-primary/40")}
        data-testid="dropzone-import"
      >
        <input ref={fileRef} type="file" accept={IMPORT_ACCEPT} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f); e.target.value = ""; }} data-testid="input-import-file" />
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/15 to-dawn/20 text-primary"><Icon icon="lucide:file-json-2" className="h-6 w-6" /></div>
        <div className="font-display text-lg font-semibold">{fileName || "Drop your export here"}</div>
        <p className="mt-1 max-w-lg text-sm text-muted-foreground">Speed Dial 2: Settings, Backup, Export (.json). Chrome or Edge: Bookmarks manager, ⋮ menu, Export bookmarks (.html). Firefox: Bookmarks, Manage bookmarks, Import and Backup, Export to HTML. Drop the file here or click to choose.</p>
      </motion.div>

      {previewM.isPending && <div className="mt-6"><RowSkeletons n={3} /></div>}
      {preview && !result && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-8 space-y-6">
          <div className="flex items-center gap-2"><Pill className="bg-primary/12 text-primary" icon="lucide:scan-search">{preview.format}</Pill><span className="text-sm text-muted-foreground">detected</span></div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Links" value={preview.totalDials} icon="lucide:link" />
            <StatCard label="Groups" value={preview.groups.length} icon="lucide:folder" />
            <StatCard label="Already saved" value={preview.duplicates} icon="lucide:copy" tone="text-dawn" />
            <StatCard label="Invalid" value={preview.invalidUrls} icon="lucide:circle-x" tone="text-destructive" />
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="glass rounded-2xl p-4">
              <div className="eyebrow mb-3">Groups</div>
              <div className="scroll-thin max-h-56 space-y-1 overflow-y-auto">{preview.groups.map((g) => <div key={g.name} className="flex justify-between text-sm"><span>{g.name}</span><span className="font-mono text-xs text-muted-foreground">{g.count}</span></div>)}</div>
            </div>
            <div className="glass rounded-2xl p-4">
              <div className="eyebrow mb-3">A taste</div>
              <div className="space-y-2">{preview.sample.slice(0, 6).map((s) => <div key={s.url} className="text-sm"><div className="truncate font-medium">{s.title}</div><div className="truncate text-xs text-muted-foreground">{s.group ? `${s.group} · ` : ""}{s.url}</div></div>)}</div>
            </div>
          </div>
          <div className="glass space-y-3 rounded-2xl p-4">
            <label className="flex items-center justify-between gap-4"><span><span className="text-sm font-medium">Check every link</span><span className="block text-xs text-muted-foreground">Find broken and moved pages after import.</span></span><Switch checked={checkLinks} onCheckedChange={setCheckLinks} data-testid="switch-check-links" /></label>
            <label className="flex items-center justify-between gap-4"><span><span className="text-sm font-medium">Skip links I already have</span><span className="block text-xs text-muted-foreground">{preview.duplicates} duplicates found.</span></span><Switch checked={skipDup} onCheckedChange={setSkipDup} data-testid="switch-skip-duplicates" /></label>
          </div>
          <Button size="lg" onClick={run} disabled={runM.isPending} className="w-full" data-testid="button-run-import"><Icon icon={runM.isPending ? "lucide:loader-circle" : "lucide:arrow-down-to-line"} className={runM.isPending ? "animate-spin" : ""} />Import {preview.totalDials} links</Button>
        </motion.div>
      )}
      {result && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-8 space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <StatCard label="Links added" value={result.dialsCreated} icon="lucide:link" tone="text-kelp" />
            <StatCard label="Groups" value={result.groupsCreated} icon="lucide:folder" />
            <StatCard label="Skipped" value={result.duplicatesSkipped} icon="lucide:copy" />
          </div>
          <JobProgress job={job ?? result.job} label={isJobActive(job ?? result.job) ? "Fetching pictures, tags and checking links" : "All done"} />
        </motion.div>
      )}

      <section className="mt-14">
        <h2 className="mb-3 font-display text-lg font-semibold">Recent background work</h2>
        {jobs.isLoading ? <RowSkeletons n={3} /> : jobs.data?.length === 0 ? <p className="text-sm text-muted-foreground">Nothing has run yet.</p> : (
          <div className="space-y-2">
            {jobs.data?.slice(0, 8).map((j) => (
              <div key={j.id} className="glass flex items-center gap-3 rounded-xl px-4 py-3 text-sm" data-testid={`row-job-${j.id}`}>
                <Icon icon={isJobActive(j) ? "lucide:loader-circle" : j.status === "failed" ? "lucide:circle-alert" : "lucide:circle-check"} className={cn("h-4 w-4", isJobActive(j) && "animate-spin text-primary", j.status === "done" && "text-kelp", j.status === "failed" && "text-destructive")} />
                <span className="capitalize">{j.kind}</span>
                <span className="font-mono text-xs text-muted-foreground">{j.processed}/{j.total}</span>
                {j.message && <span className="hidden truncate text-xs text-muted-foreground md:block">{j.message}</span>}
                <span className="ml-auto text-xs text-muted-foreground">{ago(j.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

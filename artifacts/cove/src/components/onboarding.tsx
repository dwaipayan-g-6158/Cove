import { useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { AnimatePresence, motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  usePreviewImport, useRunImport, useUpdateSettings, getGetSettingsQueryKey, type ImportPreview, type Settings, type SettingsUpdate,
} from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CoveMark } from "@/components/common";
import { useAppearance } from "@/lib/appearance";
import { errMessage, invalidateLibrary } from "@/lib/cove";
import { THEMES } from "@/lib/themes";
import { ThemeSwatch } from "@/components/theme-switcher";
import { IMPORT_ACCEPT, readImportFile, type ImportPayload } from "@/lib/import-file";
import { cn } from "@/lib/utils";
import { EXTENSION_DOWNLOAD_URL } from "@/lib/links";

const STEPS = ["Bring your links", "Save from any tab", "Make it yours"];

function ImportStep() {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [payload, setPayload] = useState<ImportPayload | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const previewM = usePreviewImport();
  const runM = useRunImport();
  const pick = async (f: File | undefined) => {
    if (!f) return;
    try {
      const p = await readImportFile(f);
      setPayload(p);
      previewM.mutate({ data: p }, { onSuccess: setPreview, onError: (e) => toast.error(errMessage(e)) });
    } catch (e) {
      toast.error(errMessage(e));
    }
  };
  const run = () => payload && runM.mutate({ data: { ...payload, checkLinks: true, skipDuplicates: true } }, {
    onSuccess: (r) => { setDone(r.dialsCreated); invalidateLibrary(qc); },
    onError: (e) => toast.error(errMessage(e)),
  });
  if (done !== null) {
    return (
      <div className="rounded-2xl bg-kelp/10 p-5 text-center" data-testid="text-onboarding-imported">
        <Icon icon="lucide:circle-check" className="mx-auto h-8 w-8 text-kelp" />
        <div className="mt-2 font-medium">{done} links imported</div>
        <p className="text-sm text-muted-foreground">Pictures, tags and link checks finish in the background.</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        {[["lucide:gauge", "Speed Dial 2", "Settings → Backup → Export"], ["simple-icons:googlechrome", "Chrome", "Bookmarks manager → ⋮ → Export"], ["simple-icons:microsoftedge", "Edge", "Favorites → ⋯ → Export favorites"]].map(([i, n, h]) => (
          <div key={n} className="rounded-xl border bg-card/60 p-3">
            <Icon icon={i!} className="mx-auto h-5 w-5 text-primary" />
            <div className="mt-1.5 font-medium">{n}</div>
            <div className="mt-0.5 text-[10.5px] leading-tight text-muted-foreground">{h}</div>
          </div>
        ))}
      </div>
      <input ref={fileRef} type="file" accept={IMPORT_ACCEPT} className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} data-testid="input-onboarding-file" />
      {preview ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl border bg-card/70 p-3 text-sm">
          <span><b>{preview.totalDials - preview.duplicates}</b> new links in <b>{preview.groups.length}</b> groups <span className="text-muted-foreground">({preview.format})</span></span>
          <Button size="sm" onClick={run} disabled={runM.isPending} data-testid="button-onboarding-import">{runM.isPending && <Icon icon="lucide:loader-circle" className="animate-spin" />}Import</Button>
        </div>
      ) : (
        <Button variant="outline" className="w-full" onClick={() => fileRef.current?.click()} disabled={previewM.isPending} data-testid="button-onboarding-choose">
          <Icon icon={previewM.isPending ? "lucide:loader-circle" : "lucide:file-up"} className={previewM.isPending ? "animate-spin" : ""} />Choose a .json or .html file
        </Button>
      )}
    </div>
  );
}

function ExtensionStep() {
  return (
    <div className="space-y-3 text-sm">
      <Button asChild variant="outline" className="w-full">
        <a href={EXTENSION_DOWNLOAD_URL} data-testid="link-onboarding-download-extension">
          <Icon icon="lucide:download" />Download the Cove extension
        </a>
      </Button>
      <ol className="space-y-2">
        {[
          "Unzip it, open chrome://extensions (or edge://extensions) and turn on Developer mode.",
          "Choose Load unpacked and pick the unzipped Cove extension folder.",
          "Click the Cove icon, paste this site's address and a token from Settings → Extension & tokens.",
        ].map((t, i) => (
          <li key={i} className="flex gap-3 rounded-xl border bg-card/60 p-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/12 font-mono text-xs text-primary">{i + 1}</span>
            <span>{t}</span>
          </li>
        ))}
      </ol>
      <p className="text-muted-foreground">Then one click saves any tab to your Inbox, and your new tab page shows your speed dial.</p>
    </div>
  );
}

function ThemeStep({ s, save }: { s: Settings; save: (p: SettingsUpdate) => void }) {
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {(["light", "dark", "auto"] as const).map((m) => (
          <button key={m} onClick={() => save({ themeMode: m })} className={cn("flex flex-1 items-center justify-center gap-2 rounded-full border p-2.5 text-sm capitalize transition", s.themeMode === m && "border-primary bg-primary/5 text-primary")} data-testid={`onboarding-theme-${m}`}>
            <Icon icon={m === "light" ? "lucide:sun" : m === "dark" ? "lucide:moon" : "lucide:sun-moon"} className="h-4 w-4" />{m}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-4 gap-2">
        {THEMES.map((t) => (
          <button key={t.id} onClick={() => save({ themeId: t.id })} className={cn("flex flex-col items-center gap-1.5 rounded-2xl p-2 transition", s.themeId === t.id ? "bg-primary/10" : "hover:bg-muted")} aria-pressed={s.themeId === t.id} data-testid={`onboarding-theme-${t.id}`}>
            <ThemeSwatch t={t} size={40} active={s.themeId === t.id} />
            <span className="text-[11px] font-medium">{t.id === "contrast" ? "Contrast" : t.name}</span>
          </button>
        ))}
      </div>
      <p className="text-center text-xs text-muted-foreground">Press T any time to switch themes.</p>
    </div>
  );
}

export function Onboarding() {
  const qc = useQueryClient();
  const { settings } = useAppearance();
  const update = useUpdateSettings();
  const [step, setStep] = useState(0);
  const [closed, setClosed] = useState(false);
  if (!settings || settings.onboarded || closed) return null;

  const save = (patch: SettingsUpdate) => {
    qc.setQueryData(getGetSettingsQueryKey(), (o: Settings | undefined) => (o ? ({ ...o, ...patch } as Settings) : o));
    update.mutate({ data: patch }, { onSuccess: (n) => qc.setQueryData(getGetSettingsQueryKey(), n) });
  };
  const finish = () => { setClosed(true); save({ onboarded: true }); };

  return (
    <Dialog open onOpenChange={(o) => !o && finish()}>
      <DialogContent className="glass-strong max-w-lg rounded-3xl" data-testid="dialog-onboarding">
        <div className="flex items-center gap-3">
          <CoveMark size={34} />
          <div className="flex-1">
            <div className="eyebrow">Welcome to Cove · Step {step + 1} of 3</div>
            <DialogTitle className="font-display text-xl">{STEPS[step]}</DialogTitle>
          </div>
        </div>
        <DialogDescription className="-mt-1">
          {step === 0 && "Import from Speed Dial 2, Chrome or Edge. Your folders become groups."}
          {step === 1 && "Install the browser extension to save the page you're on with one click."}
          {step === 2 && "Pick a look. You can change it any time in Settings."}
        </DialogDescription>
        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.18 }}>
            {step === 0 && <ImportStep />}
            {step === 1 && <ExtensionStep />}
            {step === 2 && <ThemeStep s={settings} save={save} />}
          </motion.div>
        </AnimatePresence>
        <div className="mt-2 flex items-center gap-2">
          <div className="flex gap-1.5">{STEPS.map((_, i) => <span key={i} className={cn("h-1.5 rounded-full transition-all", i === step ? "w-6 bg-primary" : "w-1.5 bg-muted-foreground/30")} />)}</div>
          <Button variant="ghost" className="ml-auto" onClick={finish} data-testid="button-onboarding-skip">Skip</Button>
          {step > 0 && <Button variant="outline" onClick={() => setStep(step - 1)}>Back</Button>}
          {step < 2
            ? <Button onClick={() => setStep(step + 1)} data-testid="button-onboarding-next">Next</Button>
            : <Button onClick={finish} data-testid="button-onboarding-finish">Start using Cove</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

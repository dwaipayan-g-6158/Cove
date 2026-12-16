import { useEffect, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  useCreateDial, usePreviewUrl, useCreateDialsBulk, useGetDial, getGetDialQueryKey, useUpdateDial,
  useListGroups, useListCollections, useBulkDialAction, useSetDialThumbnail, type UrlPreview, type Dial,
} from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Confirm, Favicon, HealthBadge, Pill, Thumb } from "@/components/common";
import { ago, errMessage, invalidateLibrary, useDebounced, useOpenDial, useRefreshPicture } from "@/lib/cove";
import { hiddenBy } from "@/lib/hidden-sites";
import { pendingPoller } from "@/lib/pending-poll";
import { adoptServerChanges, formOf, type DialForm } from "@/lib/dial-form";
import { useHiddenSites } from "@/lib/use-hidden-sites";
import { deleteWithUndo } from "@/lib/undo";
import { cn } from "@/lib/utils";

const MAX_UPLOAD = 5 * 1024 * 1024;
const THUMB_SOURCES = [
  { id: "favicon", label: "Site icon", icon: "lucide:globe" },
  { id: "capture", label: "Capture page", icon: "lucide:camera" },
  { id: "url", label: "Image link", icon: "lucide:link" },
  { id: "upload", label: "Upload", icon: "lucide:upload" },
] as const;

/** A click on a toast (its Undo button) is outside the drawer as far as Radix can tell, but it must not close it. */
const ignoreToastClicks = (e: Event) => {
  if ((e.target as HTMLElement | null)?.closest?.("[data-sonner-toast]")) e.preventDefault();
};

/** One click to keep a link's whole site out of search (Spotlight and the search page); its links stay in the library. */
function HideFromSearch({ domain }: { domain: string }) {
  const sites = useHiddenSites();
  const [busy, setBusy] = useState(false);
  const by = hiddenBy(domain, sites.hidden);
  const label = by === null ? `Hide ${domain} from search` : by === domain ? "Hidden from search" : `Hidden from search because ${by} is hidden`;
  const toggle = async () => {
    setBusy(true);
    try {
      if (by !== null) {
        await sites.show(by);
        toast.success(`${by} shows up in search again`);
      } else {
        await sites.hide(domain);
        toast.success(`${domain} is hidden from search`, { action: { label: "Undo", onClick: () => void sites.show(domain) } });
      }
    } catch (e) {
      toast.error(errMessage(e, "Couldn't change that"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/60 px-3 py-2.5">
      <div className="min-w-0">
        <div className="truncate text-sm font-medium" data-testid="label-hide-from-search">{label}</div>
        <div className="text-xs text-muted-foreground">Its links stay in your library. Search never shows them.</div>
      </div>
      <Switch checked={by !== null} onCheckedChange={() => void toggle()} disabled={busy || !sites.loaded} aria-label={label} data-testid="switch-hide-from-search" />
    </div>
  );
}

/** Change a tile's picture: the site's icon, a fresh capture of the page, an image address, or an uploaded image. */
function ThumbnailEditor({ dial }: { dial: Dial }) {
  const qc = useQueryClient();
  const setThumb = useSetDialThumbnail();
  const [mode, setMode] = useState<"url" | null>(null);
  const [imageUrl, setImageUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const current = dial.thumbnailSource === "screenshot" || dial.thumbnailSource === "capture" ? "capture" : dial.thumbnailSource === "custom" ? "url" : dial.thumbnailSource;

  const run = (source: "favicon" | "capture" | "url" | "upload", extra: { imageUrl?: string; data?: string } = {}) => {
    setBusy(source);
    setThumb.mutate({ id: dial.id, data: { source, ...extra } }, {
      onSuccess: (d) => {
        qc.setQueryData(getGetDialQueryKey(d.id), d);
        invalidateLibrary(qc);
        toast.success("Picture updated");
        setMode(null); setImageUrl("");
      },
      onError: (e) => toast.error(errMessage(e, "Couldn't change the picture")),
      onSettled: () => setBusy(null),
    });
  };
  const onFile = (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(png|jpe?g|webp|gif)$/i.test(f.type)) { toast.error("Choose a PNG, JPEG, WebP or GIF image."); return; }
    if (f.size > MAX_UPLOAD) { toast.error("That image is larger than 5 MB."); return; }
    const r = new FileReader();
    r.onload = () => run("upload", { data: String(r.result) });
    r.readAsDataURL(f);
  };

  return (
    <div className="space-y-2">
      <Label>Picture</Label>
      <div className="grid grid-cols-4 gap-1.5">
        {THUMB_SOURCES.map((o) => (
          <button
            key={o.id}
            type="button"
            disabled={!!busy}
            onClick={() => (o.id === "url" ? setMode(mode === "url" ? null : "url") : o.id === "upload" ? fileRef.current?.click() : run(o.id))}
            className={cn(
              "flex flex-col items-center gap-1 rounded-xl border px-1 py-2 text-[11px] font-medium transition hover:border-primary/50 hover:bg-primary/5 disabled:opacity-60",
              (current === o.id || mode === o.id) && "border-primary bg-primary/5 text-primary",
            )}
            data-testid={`button-thumb-${o.id}`}
          >
            <Icon icon={busy === o.id ? "lucide:loader-circle" : o.icon} className={cn("h-4 w-4", busy === o.id && "animate-spin")} />
            {o.label}
          </button>
        ))}
      </div>
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} data-testid="input-thumb-file" />
      {mode === "url" && (
        <div className="flex gap-2">
          <Input autoFocus value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && imageUrl.trim() && run("url", { imageUrl: imageUrl.trim() })} placeholder="https://…/image.png" className="font-mono text-xs" data-testid="input-thumb-url" />
          <Button size="sm" onClick={() => run("url", { imageUrl: imageUrl.trim() })} disabled={!imageUrl.trim() || !!busy} data-testid="button-thumb-url-save">Use</Button>
        </div>
      )}
      {busy === "capture" && <p className="text-xs text-muted-foreground">Opening the page and taking a picture. This takes a few seconds.</p>}
    </div>
  );
}

const normalize = (u: string) => (/^[a-z]+:\/\//i.test(u.trim()) ? u.trim() : `https://${u.trim()}`);

export function AddDialDialog({ open, onOpenChange, groupId }: { open: boolean; onOpenChange: (o: boolean) => void; groupId?: string }) {
  const qc = useQueryClient();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [titleTouched, setTitleTouched] = useState(false);
  const [preview, setPreview] = useState<UrlPreview | null>(null);
  const [bulk, setBulk] = useState("");
  const create = useCreateDial();
  const previewM = usePreviewUrl();
  const bulkM = useCreateDialsBulk();
  const dUrl = useDebounced(url, 500);
  const pmRef = useRef(previewM.mutate);
  pmRef.current = previewM.mutate;
  const touchedRef = useRef(titleTouched);
  touchedRef.current = titleTouched;

  useEffect(() => {
    if (!open) { setUrl(""); setTitle(""); setTitleTouched(false); setPreview(null); setBulk(""); }
  }, [open]);

  useEffect(() => {
    if (!/\.[a-z]{2,}/i.test(dUrl)) { setPreview(null); return; }
    pmRef.current({ data: { url: normalize(dUrl) } }, {
      onSuccess: (p) => { setPreview(p); if (!touchedRef.current && p.title) setTitle(p.title); },
      onError: () => setPreview(null),
    });
  }, [dUrl]);

  // Show a busy cursor everywhere (including over the disabled button and dialog) while saving.
  const saving = create.isPending || bulkM.isPending;
  useEffect(() => {
    if (!saving) return;
    document.documentElement.classList.add("cove-busy");
    return () => document.documentElement.classList.remove("cove-busy");
  }, [saving]);

  const submit = () => {
    if (!url.trim()) return;
    create.mutate({ data: { url: normalize(url), title: title.trim() || undefined, groupId } }, {
      onSuccess: (d) => { toast.success("Saved to your cove", { description: d.title }); invalidateLibrary(qc); onOpenChange(false); },
      onError: (e) => toast.error(errMessage(e, "Could not save that link")),
    });
  };
  const urls = bulk.split(/[\s,]+/).map((s) => s.trim()).filter((s) => /\.[a-z]{2,}/i.test(s));
  const submitBulk = () => {
    bulkM.mutate({ data: { urls: urls.map(normalize).slice(0, 500), groupId } }, {
      onSuccess: (r) => {
        toast.success(`${r.created.length} links saved`, { description: r.skipped.length ? `${r.skipped.length} skipped (already saved or invalid)` : undefined });
        invalidateLibrary(qc); onOpenChange(false);
      },
      onError: (e) => toast.error(errMessage(e)),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-lg rounded-3xl">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Save a link</DialogTitle>
          <DialogDescription>Just the address. Cove fetches the picture, tags and category for you.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="one" className="min-w-0">
          <TabsList className="mb-3 rounded-xl">
            <TabsTrigger value="one" data-testid="tab-add-one">One link</TabsTrigger>
            <TabsTrigger value="many" data-testid="tab-add-many">Paste many</TabsTrigger>
          </TabsList>
          <TabsContent value="one" className="space-y-4">
            <div className="space-y-1.5">
              <Label>URL</Label>
              <Input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} placeholder="example.com/article" data-testid="input-dial-url" />
            </div>
            <div className="space-y-1.5">
              <Label>Title <span className="text-muted-foreground">(optional)</span></Label>
              <Input value={title} onChange={(e) => { setTitle(e.target.value); setTitleTouched(true); }} placeholder={previewM.isPending ? "Reading the page…" : "We'll use the page title"} data-testid="input-dial-title" />
            </div>
            {previewM.isPending && <div className="shimmer h-20 rounded-2xl bg-muted" />}
            {preview && !previewM.isPending && (
              <div className="flex gap-3 rounded-2xl border bg-card/70 p-3">
                <Thumb thumbnailUrl={preview.imageUrl} faviconUrl={preview.faviconUrl} title={preview.title ?? preview.domain} domain={preview.domain} className="h-16 w-24 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1 text-sm">
                  <div className="truncate font-medium">{preview.title ?? preview.domain}</div>
                  <div className="line-clamp-2 break-words text-xs text-muted-foreground">{preview.description ?? preview.finalUrl}</div>
                  {!preview.reachable && <div className="mt-1 text-xs text-dawn">We couldn't reach it right now, you can still save it.</div>}
                </div>
              </div>
            )}
            {preview?.duplicateOf && (
              <div className="flex items-center gap-2 rounded-xl bg-dawn/12 px-3 py-2 text-sm text-dawn" data-testid="text-duplicate-warning">
                <Icon icon="lucide:copy" className="h-4 w-4" /> You already saved this link.
              </div>
            )}
            <DialogFooter>
              <Button onClick={submit} disabled={!url.trim() || create.isPending} aria-busy={create.isPending} className={create.isPending ? "disabled:pointer-events-auto cursor-wait" : undefined} data-testid="button-save-dial">
                {create.isPending ? <Icon icon="lucide:loader-circle" className="animate-spin" /> : <Icon icon="lucide:plus" />}Save
              </Button>
            </DialogFooter>
          </TabsContent>
          <TabsContent value="many" className="space-y-4">
            <Textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={8} placeholder={"One per line, or separated by spaces\nnews.ycombinator.com\ngithub.com/trending"} className="font-mono text-xs" data-testid="input-bulk-urls" />
            <DialogFooter className="items-center">
              <span className="mr-auto text-xs text-muted-foreground">{urls.length} links detected</span>
              <Button onClick={submitBulk} disabled={!urls.length || bulkM.isPending} aria-busy={bulkM.isPending} className={bulkM.isPending ? "disabled:pointer-events-auto cursor-wait" : undefined} data-testid="button-save-bulk">
                {bulkM.isPending && <Icon icon="lucide:loader-circle" className="animate-spin" />}Save {urls.length || ""}
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

/** Pick a group or collection then run a bulk action. */
export function MoveDialog({ ids, open, onOpenChange, onDone }: { ids: string[]; open: boolean; onOpenChange: (o: boolean) => void; onDone?: () => void }) {
  const qc = useQueryClient();
  const { data: groups } = useListGroups();
  const [g, setG] = useState<string>("");
  const bulk = useBulkDialAction();
  const go = () => bulk.mutate({ data: { ids, action: "move", groupId: g === "none" ? null : g } }, {
    onSuccess: (r) => { toast.success(`Moved ${r.affected} link${r.affected === 1 ? "" : "s"}`); invalidateLibrary(qc); onOpenChange(false); onDone?.(); },
    onError: (e) => toast.error(errMessage(e)),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-sm rounded-3xl">
        <DialogHeader><DialogTitle className="font-display">Move {ids.length} link{ids.length === 1 ? "" : "s"}</DialogTitle></DialogHeader>
        <Select value={g} onValueChange={setG}>
          <SelectTrigger data-testid="select-move-group"><SelectValue placeholder="Choose a group" /></SelectTrigger>
          <SelectContent>
            {groups?.map((x) => <SelectItem key={x.id} value={String(x.id)}>{x.name}</SelectItem>)}
            <SelectItem value="none">No group (library only)</SelectItem>
          </SelectContent>
        </Select>
        <DialogFooter><Button onClick={go} disabled={!g || bulk.isPending} data-testid="button-confirm-move">Move</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CollectionPickDialog({ ids, open, onOpenChange, onDone, remove }: { ids: string[]; open: boolean; onOpenChange: (o: boolean) => void; onDone?: () => void; remove?: boolean }) {
  const qc = useQueryClient();
  const { data: cols } = useListCollections();
  const [c, setC] = useState("");
  const bulk = useBulkDialAction();
  const go = () => bulk.mutate({ data: { ids, action: remove ? "remove_from_collection" : "add_to_collection", collectionId: c } }, {
    onSuccess: (r) => { toast.success(`${remove ? "Removed" : "Added"} ${r.affected}`); invalidateLibrary(qc); onOpenChange(false); onDone?.(); },
    onError: (e) => toast.error(errMessage(e)),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-sm rounded-3xl">
        <DialogHeader><DialogTitle className="font-display">{remove ? "Remove from" : "Add to"} collection</DialogTitle></DialogHeader>
        {cols && cols.length === 0 ? <p className="text-sm text-muted-foreground">No collections yet. Create one on the Collections page.</p> : (
          <Select value={c} onValueChange={setC}>
            <SelectTrigger data-testid="select-collection"><SelectValue placeholder="Choose a collection" /></SelectTrigger>
            <SelectContent>{cols?.map((x) => <SelectItem key={x.id} value={String(x.id)}>{x.name}</SelectItem>)}</SelectContent>
          </Select>
        )}
        <DialogFooter><Button onClick={go} disabled={!c || bulk.isPending} data-testid="button-confirm-collection">{remove ? "Remove" : "Add"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Pending = { id: string; updatedAt: string; enrichmentStatus: string };
const pendingState = (d: Pending) => (d.enrichmentStatus === "pending" || d.enrichmentStatus === "processing" ? `${d.id}:${d.updatedAt}:${d.enrichmentStatus}` : null);
const pollOpenDial = pendingPoller<Pending>((d) => (d ? pendingState(d) : null));

export function DialDrawer({ id, onOpenChange }: { id: string | null; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const { data: dial, isLoading } = useGetDial(id ?? "", {
    query: {
      enabled: !!id,
      queryKey: getGetDialQueryKey(id ?? ""),
      // A link still being fetched (a Refresh that outlasted the request) finishes in the background: keep reading it until it is done,
      // as Home's list does.
      // It stops when the link is deleted elsewhere (404), and after a few minutes on one unchanged pending state.
      refetchInterval: pollOpenDial,
    },
  });
  const { data: groups } = useListGroups();
  const update = useUpdateDial();
  const refresh = useRefreshPicture();
  const openDial = useOpenDial();
  const [form, setForm] = useState<DialForm>({ title: "", url: "", description: "", notes: "", tags: "", category: "", contentType: "", groupId: "none" });
  const initFor = useRef<string | null>(null);
  // The form as it was last filled from the link: a field still equal to it is one the person has not touched.
  const filledFrom = useRef<DialForm | null>(null);

  useEffect(() => {
    if (!id) {
      initFor.current = null;
      filledFrom.current = null;
      return;
    }
    if (!dial) return;
    const next = formOf(dial);
    if (initFor.current !== dial.id) {
      initFor.current = dial.id;
      filledFrom.current = next;
      setForm(next);
      return;
    }
    // The link changed while the drawer was open (a Refresh finished): untouched fields follow it, typed ones stay.
    const was = filledFrom.current ?? next;
    filledFrom.current = next;
    setForm((f) => adoptServerChanges(f, was, next));
  }, [dial, id]);

  const save = () => {
    if (!dial) return;
    update.mutate({
      id: dial.id,
      data: {
        title: form.title.trim() || dial.title, url: form.url.trim() || dial.url, description: form.description.trim() || null,
        notes: form.notes.trim() || null,
        tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean), category: form.category.trim() || null,
        contentType: form.contentType.trim() || null,
        ...(form.groupId !== (dial.groupId ? String(dial.groupId) : "none") ? { groupId: form.groupId === "none" ? null : form.groupId } : {}),
      },
    }, {
      onSuccess: (d) => { filledFrom.current = formOf(d); qc.setQueryData(getGetDialQueryKey(d.id), d); invalidateLibrary(qc); toast.success("Saved"); },
      onError: (e) => toast.error(errMessage(e)),
    });
  };
  const doRefresh = () => dial && refresh.run(dial.id);
  const togglePin = () => dial && update.mutate({ id: dial.id, data: { pinned: !dial.pinned } }, {
    onSuccess: (d) => { qc.setQueryData(getGetDialQueryKey(d.id), d); invalidateLibrary(qc); toast.success(d.pinned ? "Pinned" : "Unpinned"); },
  });
  const doDelete = () => {
    if (!dial) return;
    deleteWithUndo(qc, [dial.id], `Deleted “${dial.title}”`);
    onOpenChange(false);
  };
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <Sheet open={!!id} onOpenChange={onOpenChange}>
      <SheetContent className="glass-strong scroll-thin w-full overflow-y-auto border-l p-0 sm:max-w-md" onInteractOutside={ignoreToastClicks}>
        <SheetTitle className="sr-only">Link details</SheetTitle>
        {isLoading || !dial ? (
          <div className="space-y-3 p-6"><div className="shimmer aspect-[16/10] rounded-2xl bg-muted" /><div className="shimmer h-6 w-2/3 rounded bg-muted" /></div>
        ) : (
          <div>
            <Thumb thumbnailUrl={dial.thumbnailUrl} faviconUrl={dial.faviconUrl} title={dial.title} domain={dial.domain} contentType={dial.contentType} source={dial.thumbnailSource} siteColor={dial.siteColor} siteDark={dial.siteDark} url={dial.url} siteLayout={dial.siteLayout} pending={dial.enrichmentStatus === "pending" || dial.enrichmentStatus === "processing"} className="aspect-[16/10] w-full" />
            <div className="space-y-5 p-6">
              <div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground"><Favicon url={dial.faviconUrl} domain={dial.domain} />{dial.domain}</div>
                <h2 className="mt-1 font-display text-xl font-semibold leading-snug" data-testid="text-dial-title">{dial.title}</h2>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <HealthBadge status={dial.healthStatus} />
                  {dial.contentType && <Pill>{dial.contentType}</Pill>}
                  {dial.category && <Pill className="bg-primary/10 text-primary">{dial.category}</Pill>}
                  {dial.pinned && <Pill className="bg-dawn/15 text-dawn" icon="lucide:pin">Pinned</Pill>}
                </div>
                {dial.healthNote && <p className="mt-3 rounded-xl bg-muted/70 p-3 text-xs text-muted-foreground">{dial.healthNote}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => openDial(dial)} data-testid="button-drawer-open"><Icon icon="lucide:arrow-up-right" />Open</Button>
                <Button size="sm" variant="outline" onClick={togglePin} data-testid="button-drawer-pin"><Icon icon={dial.pinned ? "lucide:pin-off" : "lucide:pin"} />{dial.pinned ? "Unpin" : "Pin"}</Button>
                <Button size="sm" variant="outline" onClick={doRefresh} disabled={refresh.isPending} data-testid="button-drawer-refresh"><Icon icon="lucide:refresh-cw" className={refresh.isPending ? "animate-spin" : ""} />Refresh</Button>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={doDelete} data-testid="button-drawer-delete"><Icon icon="lucide:trash-2" />Delete</Button>
              </div>
              <HideFromSearch domain={dial.domain} />
              <div className="grid grid-cols-3 gap-2 text-center">
                {[["Visits", dial.visitCount], ["Last open", ago(dial.lastVisitedAt)], ["Saved", ago(dial.createdAt)]].map(([l, v]) => (
                  <div key={l as string} className="rounded-xl bg-muted/60 p-2"><div className="eyebrow !text-[9px]">{l}</div><div className="mt-0.5 text-xs font-medium">{v}</div></div>
                ))}
              </div>
              <div className="space-y-3">
                <ThumbnailEditor dial={dial} />
                <div className="space-y-1"><Label>Title</Label><Input value={form.title} onChange={set("title")} data-testid="input-edit-title" /></div>
                <div className="space-y-1"><Label>URL</Label><Input value={form.url} onChange={set("url")} className="font-mono text-xs" data-testid="input-edit-url" /></div>
                <div className="space-y-1">
                  <Label>Your notes</Label>
                  <Textarea value={form.notes} onChange={set("notes")} rows={3} placeholder="Why you saved it, login hints, what to read first…" data-testid="input-edit-notes" />
                  <p className="text-[11px] text-muted-foreground">Shown when you hover the tile. Spotlight and the Assistant search them too.</p>
                </div>
                <div className="space-y-1"><Label>Description</Label><Textarea value={form.description} onChange={set("description")} rows={2} data-testid="input-edit-description" /></div>
                <div className="space-y-1"><Label>Tags</Label><Input value={form.tags} onChange={set("tags")} placeholder="design, reading" data-testid="input-edit-tags" /></div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1"><Label>Category</Label><Input value={form.category} onChange={set("category")} data-testid="input-edit-category" /></div>
                  <div className="space-y-1"><Label>Kind</Label><Input value={form.contentType} onChange={set("contentType")} placeholder="Docs, Video…" data-testid="input-edit-type" /></div>
                </div>
                <div className="space-y-1">
                  <Label>Group</Label>
                  <Select value={form.groupId} onValueChange={(v) => setForm((f) => ({ ...f, groupId: v }))}>
                    <SelectTrigger data-testid="select-edit-group"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{dial.inbox ? "Inbox" : "No group (library only)"}</SelectItem>
                      {groups?.map((g) => <SelectItem key={g.id} value={String(g.id)}>{g.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <Button className="w-full" onClick={save} disabled={update.isPending} data-testid="button-save-edit">
                  {update.isPending && <Icon icon="lucide:loader-circle" className="animate-spin" />}Save changes
                </Button>
              </div>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export type { Dial };

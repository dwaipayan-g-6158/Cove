import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { Icon } from "@iconify/react";
import { motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  useListCollections, useCreateCollection, useListCollectionSuggestions, useGetCollection, getGetCollectionQueryKey,
  useUpdateCollection, useDeleteCollection, useAddCollectionItems, useRemoveCollectionItems, useListDials, getListDialsQueryKey,
  ApiError, type Collection,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Confirm, EmptyState, ErrorState, Favicon, PageHeader, Pill, Thumb, TileSkeletons } from "@/components/common";
import { IconColorPicker } from "@/components/group-dialogs";
import { DialDrawer } from "@/components/dial-dialogs";
import { SWATCHES, errMessage, invalidateLibrary, useDebounced, useOpenDial } from "@/lib/cove";
import { cn } from "@/lib/utils";

function CollectionDialog({ open, onOpenChange, collection, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; collection?: Collection | null; onSaved?: (c: Collection) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [icon, setIcon] = useState("lucide:layers");
  const [color, setColor] = useState(SWATCHES[1]);
  const create = useCreateCollection();
  const update = useUpdateCollection();
  useEffect(() => {
    if (open) { setName(collection?.name ?? ""); setDesc(collection?.description ?? ""); setIcon(collection?.icon ?? "lucide:layers"); setColor(collection?.color ?? SWATCHES[1]); }
  }, [open, collection]);
  const ok = (c: Collection) => { invalidateLibrary(qc); onOpenChange(false); onSaved?.(c); };
  const submit = () => {
    if (!name.trim()) return;
    if (collection) update.mutate({ id: collection.id, data: { name: name.trim(), description: desc.trim() || null, icon, color } }, { onSuccess: (c) => { toast.success("Collection updated"); ok(c); }, onError: (e) => toast.error(errMessage(e)) });
    else create.mutate({ data: { name: name.trim(), description: desc.trim() || undefined, icon, color } }, { onSuccess: (c) => { toast.success(`“${c.name}” created`); ok(c); }, onError: (e) => toast.error(errMessage(e)) });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-md rounded-3xl">
        <DialogHeader><DialogTitle className="font-display text-xl">{collection ? "Edit collection" : "New collection"}</DialogTitle></DialogHeader>
        <div className="space-y-1"><Label>Name</Label><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} data-testid="input-collection-name" /></div>
        <div className="space-y-1"><Label>Description</Label><Textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={2} data-testid="input-collection-description" /></div>
        <IconColorPicker icon={icon} color={color} onIcon={setIcon} onColor={setColor} />
        <DialogFooter><Button onClick={submit} disabled={!name.trim() || create.isPending || update.isPending} data-testid="button-save-collection">{collection ? "Save" : "Create"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Cover({ thumbs, color, icon }: { thumbs: string[]; color: string | null; icon: string | null }) {
  const t = thumbs.slice(0, 4);
  return (
    <div className="relative aspect-[16/10] overflow-hidden rounded-t-3xl" style={{ background: `linear-gradient(135deg, ${color ?? "#2E8F96"}33, ${color ?? "#2E8F96"}11)` }}>
      {t.length > 0 ? (
        <div className={cn("grid h-full gap-0.5", t.length > 1 && "grid-cols-2", t.length > 2 && "grid-rows-2")}>
          {t.map((src, i) => <img key={i} src={src} alt="" className={cn("h-full w-full object-cover object-top transition-transform duration-700 group-hover:scale-105", t.length === 3 && i === 0 && "row-span-2")} />)}
        </div>
      ) : (
        <div className="flex h-full items-center justify-center"><Icon icon={icon ?? "lucide:layers"} className="h-10 w-10" style={{ color: color ?? undefined }} /></div>
      )}
      <span className="absolute left-3 top-3 flex h-8 w-8 items-center justify-center rounded-xl text-white shadow" style={{ background: color ?? "#2E8F96" }}><Icon icon={icon ?? "lucide:layers"} className="h-4 w-4" /></span>
    </div>
  );
}

export function CollectionsPage() {
  const qc = useQueryClient();
  const cols = useListCollections();
  const sugg = useListCollectionSuggestions();
  const create = useCreateCollection();
  const del = useDeleteCollection();
  const [dlg, setDlg] = useState<{ open: boolean; c: Collection | null }>({ open: false, c: null });
  const [delC, setDelC] = useState<Collection | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [, setLoc] = useLocation();
  const suggestions = (sugg.data ?? []).filter((s) => !dismissed.includes(s.key));

  return (
    <div>
      <PageHeader eyebrow="Curated" title={<>Your <span className="font-serif-i font-normal text-primary">collections</span></>} sub="Hand-picked sets of links that belong together, across any group." actions={<Button onClick={() => setDlg({ open: true, c: null })} data-testid="button-new-collection"><Icon icon="lucide:plus" />New collection</Button>} />

      {suggestions.length > 0 && (
        <section className="mb-12">
          <div className="mb-4 flex items-center gap-2"><Icon icon="lucide:sparkles" className="h-4 w-4 text-dawn" /><h2 className="font-display text-lg font-semibold">Cove noticed some patterns</h2></div>
          <div className="scroll-thin -mx-1 flex gap-4 overflow-x-auto px-1 pb-2">
            {suggestions.map((s, i) => (
              <motion.div key={s.key} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0, transition: { delay: i * 0.05 } }} className="glass w-72 shrink-0 rounded-3xl p-4" data-testid={`suggestion-${s.key}`}>
                <div className="mb-3 flex -space-x-3">
                  {s.sampleThumbnails.slice(0, 4).map((t, j) => <img key={j} src={t} alt="" className="h-12 w-16 rounded-lg object-cover object-top ring-2 ring-card" />)}
                </div>
                <div className="font-display font-semibold">{s.name}</div>
                <p className="mt-0.5 text-xs text-muted-foreground">{s.reason}</p>
                <div className="mt-1"><Pill>{s.dialIds.length} links · by {s.basis.replace("_", " ")}</Pill></div>
                <div className="mt-4 flex gap-2">
                  <Button size="sm" disabled={create.isPending} onClick={() => create.mutate({ data: { name: s.name, dialIds: s.dialIds } }, {
                    onSuccess: (c) => { toast.success(`“${c.name}” collected`, { description: `${s.dialIds.length} links` }); invalidateLibrary(qc); },
                    onError: (e) => toast.error(errMessage(e)),
                  })} data-testid={`button-accept-${s.key}`}><Icon icon="lucide:check" />Keep it</Button>
                  <Button size="sm" variant="ghost" onClick={() => setDismissed((d) => [...d, s.key])} data-testid={`button-dismiss-${s.key}`}>Not now</Button>
                </div>
              </motion.div>
            ))}
          </div>
        </section>
      )}

      {cols.isError ? <ErrorState onRetry={() => cols.refetch()} /> : cols.isLoading ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3"><TileSkeletons n={6} /></div>
      ) : cols.data?.length === 0 ? (
        <EmptyState icon="lucide:layers" title="No collections yet" body="Gather links for a trip, a project, or a rabbit hole. Accept a suggestion above or start fresh." action={<Button onClick={() => setDlg({ open: true, c: null })} data-testid="button-empty-new-collection">New collection</Button>} />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {cols.data?.map((c, i) => (
            <motion.div key={c.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0, transition: { delay: i * 0.04 } }} className="group glass overflow-hidden rounded-3xl transition hover:-translate-y-1 hover:shadow-xl" data-testid={`card-collection-${c.id}`}>
              <Link href={`/collections/${c.id}`} className="block">
                <Cover thumbs={c.coverThumbnails} color={c.color} icon={c.icon} />
                <div className="p-4 pb-2">
                  <div className="font-display text-lg font-semibold">{c.name}</div>
                  <p className="line-clamp-1 text-sm text-muted-foreground">{c.description || `${c.dialCount} links`}</p>
                </div>
              </Link>
              <div className="flex items-center justify-between px-4 pb-3">
                <span className="font-mono text-xs text-muted-foreground">{c.dialCount} links</span>
                <div className="flex opacity-0 transition group-hover:opacity-100">
                  <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setDlg({ open: true, c })} data-testid={`button-edit-collection-${c.id}`}><Icon icon="lucide:pencil" /></Button>
                  <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => setDelC(c)} data-testid={`button-delete-collection-${c.id}`}><Icon icon="lucide:trash-2" /></Button>
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      )}
      <CollectionDialog open={dlg.open} collection={dlg.c} onOpenChange={(o) => setDlg((s) => ({ ...s, open: o }))} onSaved={(c) => !dlg.c && setLoc(`/collections/${c.id}`)} />
      <Confirm open={!!delC} onOpenChange={(o) => !o && setDelC(null)} title={`Delete “${delC?.name}”?`} body="The links stay in your library; only the collection goes." onConfirm={() => delC && del.mutate({ id: delC.id }, { onSuccess: () => { toast.success("Collection deleted"); invalidateLibrary(qc); }, onError: (e) => toast.error(errMessage(e)) })} />
    </div>
  );
}

function AddLinksDialog({ collectionId, existing, open, onOpenChange }: { collectionId: string; existing: string[]; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 250);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const params = { q: dq || undefined, limit: 40, sort: "recent" as const };
  const { data, isLoading } = useListDials(params, { query: { enabled: open, queryKey: getListDialsQueryKey(params) } });
  const add = useAddCollectionItems();
  const go = () => add.mutate({ id: collectionId, data: { dialIds: [...sel] } }, {
    onSuccess: () => { toast.success(`Added ${sel.size} link${sel.size === 1 ? "" : "s"}`); invalidateLibrary(qc); setSel(new Set()); onOpenChange(false); },
    onError: (e) => toast.error(errMessage(e)),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-lg rounded-3xl">
        <DialogHeader><DialogTitle className="font-display">Add links</DialogTitle><DialogDescription>Pick from your library.</DialogDescription></DialogHeader>
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your library" data-testid="input-add-links-search" />
        <div className="scroll-thin max-h-80 space-y-1 overflow-y-auto pb-1">
          {isLoading && <div className="shimmer h-40 rounded-xl bg-muted" />}
          {data?.items.map((d) => {
            const already = existing.includes(d.id);
            return (
              <label key={d.id} className={cn("flex cursor-pointer items-center gap-3 rounded-xl p-2 hover:bg-muted/60", already && "opacity-50")}>
                <Checkbox disabled={already} checked={already || sel.has(d.id)} onCheckedChange={() => setSel((s) => { const n = new Set(s); n.has(d.id) ? n.delete(d.id) : n.add(d.id); return n; })} data-testid={`check-add-${d.id}`} />
                <Favicon url={d.faviconUrl} domain={d.domain} />
                <span className="min-w-0 flex-1 truncate text-sm">{d.title}</span>
                <span className="text-xs text-muted-foreground">{d.domain}</span>
              </label>
            );
          })}
        </div>
        <DialogFooter><Button onClick={go} disabled={!sel.size || add.isPending} data-testid="button-add-links">Add {sel.size || ""}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CollectionDetailPage() {
  const params = useParams<{ id: string }>();
  const id = String(params.id ?? "");
  const qc = useQueryClient();
  const [, setLoc] = useLocation();
  const { data, isLoading, isError, error, refetch } = useGetCollection(id, { query: { enabled: !!id, queryKey: getGetCollectionQueryKey(id) } });
  const remove = useRemoveCollectionItems();
  const del = useDeleteCollection();
  const openDial = useOpenDial();
  const [edit, setEdit] = useState(false);
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [drawer, setDrawer] = useState<string | null>(null);

  if (isError && error instanceof ApiError && error.status === 404) {
    return (
      <EmptyState
        icon="lucide:search-x"
        title="Collection not found"
        body="It may have been deleted, or the link is wrong."
        action={<Button variant="outline" asChild><Link href="/collections" data-testid="button-back-collections">Back to collections</Link></Button>}
      />
    );
  }
  if (isError) return <ErrorState onRetry={() => refetch()} message="This collection may have been deleted." />;
  const c = data?.collection;
  return (
    <div>
      <Link href="/collections" className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="link-back-collections"><Icon icon="lucide:arrow-left" className="h-4 w-4" />Collections</Link>
      {isLoading || !c ? <div className="shimmer mb-8 h-24 rounded-3xl bg-muted" /> : (
        <PageHeader
          eyebrow={`${c.dialCount} links`}
          title={<span className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-2xl text-white" style={{ background: c.color ?? "#2E8F96" }}><Icon icon={c.icon ?? "lucide:layers"} className="h-5 w-5" /></span>{c.name}</span>}
          sub={c.description}
          actions={<>
            <Button onClick={() => setAdding(true)} data-testid="button-add-to-collection"><Icon icon="lucide:plus" />Add links</Button>
            <Button variant="outline" className="glass" onClick={() => setEdit(true)} data-testid="button-edit-collection"><Icon icon="lucide:pencil" />Edit</Button>
            <Button variant="ghost" className="text-destructive" onClick={() => setConfirm(true)} data-testid="button-delete-collection"><Icon icon="lucide:trash-2" /></Button>
          </>}
        />
      )}
      {isLoading ? <div className="dial-grid" style={{ ["--cols" as string]: 4 }}><TileSkeletons n={8} /></div> : data && data.dials.length === 0 ? (
        <EmptyState icon="lucide:layers" title="Nothing in here yet" body="Add links from your library, or from Home with right-click, Add to collection." action={<Button onClick={() => setAdding(true)}>Add links</Button>} />
      ) : (
        <div className="dial-grid" style={{ ["--cols" as string]: 4 }}>
          {data?.dials.map((d, i) => (
            <motion.div key={d.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: i * 0.03 } }} className="group relative">
              <button onClick={() => openDial(d)} className="block w-full overflow-hidden rounded-2xl shadow-sm ring-1 ring-border/60 transition hover:-translate-y-1 hover:shadow-lg" data-testid={`tile-collection-dial-${d.id}`}>
                <Thumb thumbnailUrl={d.thumbnailUrl} faviconUrl={d.faviconUrl} title={d.title} domain={d.domain} contentType={d.contentType} source={d.thumbnailSource} siteColor={d.siteColor} siteDark={d.siteDark} url={d.url} siteLayout={d.siteLayout} className="aspect-[16/10] w-full" />
              </button>
              <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition group-hover:opacity-100">
                <button onClick={() => setDrawer(d.id)} className="rounded-full bg-black/45 p-1.5 text-white backdrop-blur" data-testid={`button-detail-${d.id}`}><Icon icon="lucide:pencil" className="h-3.5 w-3.5" /></button>
                <button onClick={() => remove.mutate({ id, data: { dialIds: [d.id] } }, { onSuccess: () => { toast.success("Removed from collection"); invalidateLibrary(qc); }, onError: (e) => toast.error(errMessage(e)) })} className="rounded-full bg-black/45 p-1.5 text-white backdrop-blur" data-testid={`button-remove-${d.id}`}><Icon icon="lucide:minus" className="h-3.5 w-3.5" /></button>
              </div>
              <div className="mt-2 flex items-center gap-1.5 px-1"><Favicon url={d.faviconUrl} domain={d.domain} className="h-3.5 w-3.5" /><span className="truncate text-[13px] font-medium">{d.title}</span></div>
            </motion.div>
          ))}
        </div>
      )}
      {c && <CollectionDialog open={edit} onOpenChange={setEdit} collection={c} onSaved={() => qc.invalidateQueries({ queryKey: getGetCollectionQueryKey(id) })} />}
      {c && <AddLinksDialog collectionId={id} existing={data?.dials.map((d) => d.id) ?? []} open={adding} onOpenChange={setAdding} />}
      <DialDrawer id={drawer} onOpenChange={(o) => !o && setDrawer(null)} />
      <Confirm open={confirm} onOpenChange={setConfirm} title="Delete this collection?" body="The links stay in your library." onConfirm={() => del.mutate({ id }, { onSuccess: () => { toast.success("Collection deleted"); invalidateLibrary(qc); setLoc("/collections"); }, onError: (e) => toast.error(errMessage(e)) })} />
    </div>
  );
}

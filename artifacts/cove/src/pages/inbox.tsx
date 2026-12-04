import { useState } from "react";
import { useLocation } from "wouter";
import { Icon } from "@iconify/react";
import { AnimatePresence, motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useListDials, getListDialsQueryKey, useListGroups, useUpdateDial, type Dial, type Group } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState, ErrorState, Favicon, PageHeader, RowSkeletons, Thumb } from "@/components/common";
import { DialDrawer } from "@/components/dial-dialogs";
import { ago, errMessage, invalidateLibrary, useOpenDial } from "@/lib/cove";
import { deleteWithUndo, usePendingDeletes } from "@/lib/undo";

const PARAMS = { inbox: true, sort: "recent" as const, limit: 200 };

function InboxRow({ d, groups, onFile, onArchive, onDelete, onEdit }: {
  d: Dial; groups: Group[];
  onFile: (d: Dial, g: Group) => void; onArchive: (d: Dial) => void; onDelete: (d: Dial) => void; onEdit: (d: Dial) => void;
}) {
  const openDial = useOpenDial();
  const pending = d.enrichmentStatus === "pending" || d.enrichmentStatus === "processing";
  const home = groups[0];
  return (
    <motion.div layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 40, transition: { duration: 0.18 } }} className="glass flex flex-col gap-3 rounded-2xl p-3 sm:flex-row sm:items-center" data-testid={`inbox-row-${d.id}`}>
      <button onClick={() => openDial(d)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <Thumb thumbnailUrl={d.thumbnailUrl} faviconUrl={d.faviconUrl} title={d.title} domain={d.domain} contentType={d.contentType} source={d.thumbnailSource} siteColor={d.siteColor} siteDark={d.siteDark} url={d.url} siteLayout={d.siteLayout} pending={pending} className="h-14 w-24 shrink-0 rounded-xl" />
        <span className="min-w-0">
          <span className="block truncate font-medium hover:text-primary">{d.title}</span>
          <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground"><Favicon url={d.faviconUrl} domain={d.domain} className="h-3 w-3" />{d.domain} · saved {ago(d.createdAt)}</span>
          {d.notes && <span className="mt-0.5 block truncate text-xs italic text-muted-foreground"><Icon icon="lucide:sticky-note" className="mr-1 inline h-3 w-3 align-[-2px]" />{d.notes}</span>}
        </span>
      </button>
      <div className="flex shrink-0 items-center gap-1">
        <div className="flex">
          <Button size="sm" className="rounded-r-none" disabled={!home} onClick={() => home && onFile(d, home)} data-testid={`button-file-home-${d.id}`}>
            <Icon icon="lucide:layout-grid" />Move to {home?.name ?? "Home"}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" className="rounded-l-none border-l border-primary-foreground/20 px-2" aria-label="Choose a group" data-testid={`button-file-pick-${d.id}`}><Icon icon="lucide:chevron-down" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="glass-strong w-52 rounded-xl">
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Move to group</DropdownMenuLabel>
              {groups.map((g) => (
                <DropdownMenuItem key={g.id} onClick={() => onFile(d, g)}>
                  <span className="flex h-4 w-4 items-center justify-center rounded text-white" style={{ background: g.color ?? "hsl(var(--primary))" }}><Icon icon={g.icon ?? "lucide:anchor"} className="h-2.5 w-2.5" /></span>{g.name}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onEdit(d)}><Icon icon="lucide:pencil" />Edit details & notes</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <Button size="sm" variant="ghost" onClick={() => onArchive(d)} title="Archive: keep it in your Library, off Home" data-testid={`button-archive-${d.id}`}><Icon icon="lucide:archive" /><span className="hidden md:inline">Archive</span></Button>
        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => onDelete(d)} aria-label="Delete" data-testid={`button-inbox-delete-${d.id}`}><Icon icon="lucide:trash-2" /></Button>
      </div>
    </motion.div>
  );
}

export default function InboxPage() {
  const qc = useQueryClient();
  const q = useListDials(PARAMS, { query: { queryKey: getListDialsQueryKey(PARAMS), refetchInterval: 30_000 } });
  const groups = useListGroups().data ?? [];
  const update = useUpdateDial();
  const deleting = usePendingDeletes();
  const [gone, setGone] = useState<Set<number>>(new Set());
  const [drawer, setDrawer] = useState<number | null>(null);
  const [, setLoc] = useLocation();
  const items = (q.data?.items ?? []).filter((d) => !deleting.has(d.id) && !gone.has(d.id));

  const hide = (id: number, on: boolean) => setGone((s) => { const n = new Set(s); on ? n.add(id) : n.delete(id); return n; });
  const patch = (d: Dial, data: { groupId: number | null; inbox: boolean }, done: string) => {
    hide(d.id, true);
    update.mutate({ id: d.id, data }, {
      onSuccess: () => {
        toast.success(done, {
          description: d.title,
          action: { label: "Undo", onClick: () => update.mutate({ id: d.id, data: { inbox: true, groupId: null } }, { onSuccess: () => { hide(d.id, false); invalidateLibrary(qc); } }) },
        });
        invalidateLibrary(qc);
      },
      onError: (e) => { hide(d.id, false); toast.error(errMessage(e)); },
    });
  };

  return (
    <div className="max-w-4xl">
      <PageHeader
        eyebrow="Read later"
        title={<>Your <span className="font-serif-i font-normal text-primary">Inbox</span></>}
        sub="Links saved from the browser extension land here. Move each one to a group, archive it to your Library, or let it go."
      />
      {q.isLoading ? <RowSkeletons n={4} /> : q.isError ? (
        <ErrorState message="Your Inbox didn't load. Nothing was lost." onRetry={() => q.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon="lucide:inbox"
          title="Inbox zero"
          body="Use the Cove extension's “Inbox (sort later)” option to save a page now and decide where it goes later."
          action={<Button variant="outline" onClick={() => setLoc("/settings#tokens")} data-testid="button-inbox-setup-extension"><Icon icon="lucide:puzzle" />Set up the extension</Button>}
        />
      ) : (
        <>
          <div className="mb-3 text-sm text-muted-foreground" data-testid="text-inbox-total">{items.length} waiting</div>
          <div className="space-y-2">
            <AnimatePresence initial={false}>
              {items.map((d) => (
                <InboxRow
                  key={d.id}
                  d={d}
                  groups={groups}
                  onFile={(x, g) => patch(x, { groupId: g.id, inbox: false }, `Moved to ${g.name}`)}
                  onArchive={(x) => patch(x, { groupId: null, inbox: false }, "Archived to your Library")}
                  onDelete={(x) => deleteWithUndo(qc, [x.id], `Deleted “${x.title}”`)}
                  onEdit={(x) => setDrawer(x.id)}
                />
              ))}
            </AnimatePresence>
          </div>
        </>
      )}
      <DialDrawer id={drawer} onOpenChange={(o) => !o && setDrawer(null)} />
    </div>
  );
}

import { useState } from "react";
import { Link, useParams } from "wouter";
import { Icon } from "@iconify/react";
import {
  useGetVaultOverview, useListVaultUsers, useGetVaultUserLibrary, getGetVaultUserLibraryQueryKey, useListVaultAudit, useListVaultBookmarks, type VaultUser,
} from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { ErrorState, Favicon, PageHeader, Pill, RowSkeletons, StatCard, Thumb } from "@/components/common";
import { ago } from "@/lib/cove";

function VaultNav() {
  return (
    <div className="mb-6 flex gap-2 text-sm">
      <Link href="/vault" className="glass rounded-full px-3 py-1.5" data-testid="link-vault-overview">Overview</Link>
      <Link href="/vault/bookmarks" className="glass rounded-full px-3 py-1.5" data-testid="link-vault-bookmarks">All bookmarks</Link>
      <Link href="/vault/audit" className="glass rounded-full px-3 py-1.5" data-testid="link-vault-audit">Audit log</Link>
    </div>
  );
}

function UserRow({ u }: { u: VaultUser }) {
  return (
    <Link href={`/vault/users/${u.id}`} className="flex items-center gap-4 border-b border-border/50 px-4 py-3 text-sm transition last:border-0 hover:bg-primary/5" data-testid={`row-vault-user-${u.id}`}>
      <div className="min-w-0 flex-1"><div className="truncate font-medium">{u.name ?? u.email}</div><div className="truncate text-xs text-muted-foreground">{u.email}</div></div>
      {!u.activated && <Pill className="bg-dawn/14 text-dawn">not activated</Pill>}
      <span className="hidden font-mono text-xs text-muted-foreground sm:block">{u.dialCount} links · {u.groupCount} groups · {u.collectionCount} coll.</span>
      <span className="w-28 text-right text-xs text-muted-foreground">{ago(u.lastSeenAt)}</span>
    </Link>
  );
}

export function VaultPage() {
  const ov = useGetVaultOverview();
  const users = useListVaultUsers();
  const [q, setQ] = useState("");
  const list = (users.data ?? []).filter((u) => `${u.email} ${u.name ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <PageHeader eyebrow="Platform" title="Vault" sub="View-only overview of the platform. Every look inside a library is recorded." />
      <VaultNav />
      {ov.isError ? <ErrorState onRetry={() => ov.refetch()} /> : (
        <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-5">
          {ov.data ? (<>
            <StatCard label="Users" value={ov.data.totalUsers} icon="lucide:users" />
            <StatCard label="Active 7d" value={ov.data.activeUsers} icon="lucide:activity" tone="text-kelp" />
            <StatCard label="Links" value={ov.data.totalDials} icon="lucide:link" />
            <StatCard label="Groups" value={ov.data.totalGroups} icon="lucide:folder" />
            <StatCard label="Pending invites" value={ov.data.pendingInvites} icon="lucide:mail" tone="text-dawn" />
          </>) : Array.from({ length: 5 }).map((_, i) => <div key={i} className="shimmer h-[86px] rounded-2xl bg-muted" />)}
        </div>
      )}
      <div className="mb-3 flex items-center justify-between gap-4">
        <h2 className="font-display text-lg font-semibold">All users</h2>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by email or name" className="max-w-xs" data-testid="input-vault-filter" />
      </div>
      {users.isLoading ? <RowSkeletons /> : <div className="glass overflow-hidden rounded-2xl">{list.map((u) => <UserRow key={u.id} u={u} />)}{list.length === 0 && <p className="p-4 text-sm text-muted-foreground">No users match.</p>}</div>}
    </div>
  );
}

/** Copies `<origin>/recover#login=<email>` so an admin can send a reset link that skips the "last password" step. */
function CopyResetLink({ email }: { email: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const url = `${window.location.origin}/recover#login=${encodeURIComponent(email)}`;
    try { await navigator.clipboard.writeText(url); } catch { window.prompt("Copy this reset link", url); }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button type="button" onClick={copy} className="glass inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm hover:text-primary" data-testid="button-copy-reset-link">
      <Icon icon={copied ? "lucide:check" : "lucide:key-round"} className="h-4 w-4" />{copied ? "Link copied" : "Copy reset link"}
    </button>
  );
}

export function VaultUserPage() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading, isError, refetch } = useGetVaultUserLibrary(id, { query: { enabled: !!id, queryKey: getGetVaultUserLibraryQueryKey(id) } });
  if (isError) return <ErrorState onRetry={() => refetch()} />;
  return (
    <div>
      <Link href="/vault" className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="link-back-vault"><Icon icon="lucide:arrow-left" className="h-4 w-4" />Vault</Link>
      <div className="mb-6 flex items-center gap-2 rounded-2xl bg-dawn/12 px-4 py-3 text-sm text-dawn" data-testid="text-access-logged"><Icon icon="lucide:eye" className="h-4 w-4" />Read-only view. This access has been recorded in the audit log.</div>
      {isLoading || !data ? <RowSkeletons /> : (<>
        <PageHeader eyebrow={data.user.email} title={data.user.name ?? data.user.email} sub={`Joined ${ago(data.user.createdAt)} · last seen ${ago(data.user.lastSeenAt)}`} />
        <div className="-mt-4 mb-6"><CopyResetLink email={data.user.email} /></div>
        <div className="mb-8 flex flex-wrap gap-2">{data.groups.map((g) => <Pill key={g.id} icon={g.icon ?? undefined}>{g.name} · {g.dialCount}{g.isLocked ? " · locked" : ""}</Pill>)}</div>
        {data.collections.length > 0 && <div className="mb-8 flex flex-wrap gap-2">{data.collections.map((c) => <Pill key={c.id} className="bg-primary/10 text-primary" icon="lucide:layers">{c.name} · {c.dialCount}</Pill>)}</div>}
        <div className="dial-grid" style={{ ["--cols" as string]: 5 }}>
          {data.dials.map((d) => (
            <div key={d.id}>
              <div className="overflow-hidden rounded-2xl ring-1 ring-border/60"><Thumb thumbnailUrl={d.thumbnailUrl} faviconUrl={d.faviconUrl} title={d.title} domain={d.domain} contentType={d.contentType} source={d.thumbnailSource} siteColor={d.siteColor} siteDark={d.siteDark} url={d.url} siteLayout={d.siteLayout} className="aspect-[16/10] w-full" /></div>
              <div className="mt-2 flex items-center gap-1.5 px-1"><Favicon url={d.faviconUrl} domain={d.domain} className="h-3.5 w-3.5" /><span className="truncate text-[13px]">{d.title}</span></div>
            </div>
          ))}
        </div>
      </>)}
    </div>
  );
}

export function VaultBookmarksPage() {
  const { data, isLoading, isError, refetch } = useListVaultBookmarks();
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const list = (data ?? []).filter((b) =>
    !needle || `${b.title} ${b.url} ${b.ownerEmail} ${b.ownerName ?? ""} ${b.groupName ?? ""}`.toLowerCase().includes(needle),
  );
  return (
    <div>
      <PageHeader eyebrow="Platform" title="All bookmarks" sub="Every user's bookmarks, read-only. Opening this page is recorded in the audit log." />
      <VaultNav />
      <div className="mb-3 flex items-center justify-between gap-4">
        <span className="text-sm text-muted-foreground" data-testid="text-vault-bookmark-count">{data ? `${list.length} of ${data.length}` : ""}</span>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by title, URL, owner or group" className="max-w-xs" data-testid="input-vault-bookmarks-filter" />
      </div>
      {isError ? <ErrorState onRetry={() => refetch()} /> : isLoading ? <RowSkeletons /> : (
        <div className="glass overflow-hidden rounded-2xl">
          {list.length === 0 && <p className="p-4 text-sm text-muted-foreground">No bookmarks match.</p>}
          {list.map((b) => (
            <div key={b.id} className="flex items-center gap-3 border-b border-border/50 px-4 py-3 text-sm last:border-0" data-testid={`row-vault-bookmark-${b.id}`}>
              <Favicon url={b.faviconUrl} domain={b.domain} className="h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <a href={b.url} target="_blank" rel="noopener noreferrer" className="block truncate font-medium hover:text-primary">{b.title || b.url}</a>
                <div className="truncate text-xs text-muted-foreground">{b.domain}{b.groupName ? ` · ${b.groupName}` : ""}</div>
              </div>
              <Link href={`/vault/users/${b.ownerId}`} className="hidden max-w-[14rem] truncate text-xs text-muted-foreground hover:text-foreground sm:block">{b.ownerName ?? b.ownerEmail}</Link>
              <span className="w-24 text-right text-xs text-muted-foreground">{ago(b.createdAt)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function VaultAuditPage() {
  const { data, isLoading, isError, refetch } = useListVaultAudit();
  return (
    <div>
      <PageHeader eyebrow="Platform" title="Audit log" sub="Every Vault action, newest first." />
      <VaultNav />
      {isError ? <ErrorState onRetry={() => refetch()} /> : isLoading ? <RowSkeletons /> : (
        <div className="glass overflow-hidden rounded-2xl">
          {data?.length === 0 && <p className="p-4 text-sm text-muted-foreground">Nothing recorded yet.</p>}
          {data?.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-3 border-b border-border/50 px-4 py-3 text-sm last:border-0" data-testid={`row-audit-${a.id}`}>
              <Pill>{a.action}</Pill>
              <span className="text-muted-foreground">{a.actorEmail}</span>
              {a.targetEmail && <><Icon icon="lucide:arrow-right" className="h-3 w-3 text-muted-foreground" /><span>{a.targetEmail}</span></>}
              {a.detail && <span className="truncate text-xs text-muted-foreground">{a.detail}</span>}
              <span className="ml-auto text-xs text-muted-foreground">{new Date(a.createdAt).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

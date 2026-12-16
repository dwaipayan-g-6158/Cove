import { useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "wouter";
import { Icon } from "@iconify/react";
import {
  useGetVaultOverview, useListVaultUsers, useGetVaultUserLibrary, getGetVaultUserLibraryQueryKey, useListVaultAudit, useListVaultBookmarks, type Dial, type VaultUser,
} from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { ErrorState, Favicon, PageHeader, Pill, RowSkeletons, StatCard } from "@/components/common";
import { ago } from "@/lib/cove";
import { cn } from "@/lib/utils";
import { arrangeLibrary, type GroupSection } from "@/lib/vault-library";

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
        <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-4">
          {ov.data ? (<>
            <StatCard label="Users" value={ov.data.totalUsers} icon="lucide:users" />
            <StatCard label="Active 7d" value={ov.data.activeUsers} icon="lucide:activity" tone="text-kelp" />
            <StatCard label="Links" value={ov.data.totalDials} icon="lucide:link" />
            <StatCard label="Groups" value={ov.data.totalGroups} icon="lucide:folder" />
          </>) : Array.from({ length: 4 }).map((_, i) => <div key={i} className="shimmer h-[86px] rounded-2xl bg-muted" />)}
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

function LibraryRow({ d }: { d: Dial }) {
  return (
    <div className="flex items-center gap-3 border-b border-border/50 px-4 py-2.5 text-sm last:border-0" data-testid={`row-vault-library-dial-${d.id}`}>
      <Favicon url={d.faviconUrl} domain={d.domain} className="h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <a href={d.url} target="_blank" rel="noopener noreferrer" className="block truncate font-medium hover:text-primary">{d.title || d.url}</a>
        <div className="truncate text-xs text-muted-foreground">{d.domain}</div>
      </div>
      <span className="shrink-0 whitespace-nowrap text-right text-xs text-muted-foreground">{ago(d.createdAt)}</span>
    </div>
  );
}

function LibraryGroup({ s }: { s: GroupSection }) {
  const { group: g, dials } = s;
  return (
    <div className="glass overflow-hidden rounded-2xl" data-testid={`vault-library-group-${g.id}`}>
      <div className="flex flex-wrap items-center gap-2 border-b border-border/50 px-4 py-2.5 last:border-0">
        {g.icon && <Icon icon={g.icon} className="h-4 w-4 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 truncate font-medium">{g.name}</span>
        <span className="font-mono text-xs text-muted-foreground">{dials.length}</span>
        {g.isLocked && <Pill icon="lucide:lock" className="bg-dawn/14 text-dawn">locked</Pill>}
        {g.shareEnabled && <Pill icon="lucide:share-2">shared</Pill>}
      </div>
      {dials.map((d) => <LibraryRow key={d.id} d={d} />)}
    </div>
  );
}

function LibrarySection({ testId, icon, title, children }: { testId: string; icon?: string | null; title: string; children: ReactNode }) {
  return (
    <section data-testid={testId}>
      <h3 className="eyebrow mb-2 flex items-center gap-1.5">{icon && <Icon icon={icon} className="h-3.5 w-3.5" />}{title}</h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/** One person's library, read-only, laid out as they organized it: workspace → group, then Inbox. Opening it is audit-logged by the API. */
function VaultLibraryPanel({ userId, as: Heading = "h2" }: { userId: string; as?: "h1" | "h2" }) {
  const { data, isLoading, isError, refetch } = useGetVaultUserLibrary(userId, { query: { enabled: !!userId, queryKey: getGetVaultUserLibraryQueryKey(userId) } });
  const [q, setQ] = useState("");
  const arranged = useMemo(() => (data ? arrangeLibrary(data, q) : null), [data, q]);
  if (isError) return <ErrorState onRetry={() => refetch()} message="We couldn't open that person's library." />;
  if (isLoading || !data || !arranged) return <RowSkeletons />;
  const { user } = data;
  const { sections, inbox, other } = arranged;
  const noBookmarks = data.dials.length === 0;
  const hasOther = other.groups.length > 0 || other.dials.length > 0;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Heading className="truncate font-display text-2xl font-semibold">{user.name ?? user.email}</Heading>
          <p className="mt-1 text-sm text-muted-foreground">{user.name ? `${user.email} · ` : ""}Joined {ago(user.createdAt)} · last seen {ago(user.lastSeenAt)}</p>
        </div>
        <CopyResetLink email={user.email} />
      </div>
      <div className="mb-4 flex items-center gap-2 rounded-2xl bg-dawn/12 px-4 py-3 text-sm text-dawn" data-testid="text-access-logged"><Icon icon="lucide:eye" className="h-4 w-4 shrink-0" />Read-only view. This access has been recorded in the audit log.</div>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter this library" aria-label="Filter this library" className="mb-5 max-w-sm" data-testid="input-vault-library-filter" />
      {noBookmarks && <p className="glass mb-5 rounded-2xl p-4 text-sm text-muted-foreground" data-testid="text-vault-library-empty">No bookmarks yet.</p>}
      {!noBookmarks && q.trim() !== "" && arranged.matchCount === 0 && <p className="glass mb-5 rounded-2xl p-4 text-sm text-muted-foreground">No bookmarks match.</p>}
      <div className="space-y-6">
        {sections.map(({ workspace: w, groups }) => (
          <LibrarySection key={w.id} testId={`vault-library-section-${w.id}`} icon={w.icon} title={w.name}>
            {groups.length === 0 ? <p className="text-sm text-muted-foreground">No groups yet.</p> : groups.map((s) => <LibraryGroup key={s.group.id} s={s} />)}
          </LibrarySection>
        ))}
        {inbox.length > 0 && (
          <LibrarySection testId="vault-library-inbox" icon="lucide:inbox" title={`Inbox · ${inbox.length} not yet sorted`}>
            <div className="glass overflow-hidden rounded-2xl">{inbox.map((d) => <LibraryRow key={d.id} d={d} />)}</div>
          </LibrarySection>
        )}
        {hasOther && (
          <LibrarySection testId="vault-library-other" icon="lucide:circle-help" title="Other · no workspace or group found">
            {other.groups.map((s) => <LibraryGroup key={s.group.id} s={s} />)}
            {other.dials.length > 0 && <div className="glass overflow-hidden rounded-2xl">{other.dials.map((d) => <LibraryRow key={d.id} d={d} />)}</div>}
          </LibrarySection>
        )}
      </div>
      {data.collections.length > 0 && (
        <div className="mt-6">
          <div className="eyebrow mb-2">Collections</div>
          <div className="flex flex-wrap gap-2">{data.collections.map((c) => <Pill key={c.id} className="bg-primary/10 text-primary" icon="lucide:layers">{c.name} · {c.dialCount}</Pill>)}</div>
        </div>
      )}
    </div>
  );
}

export function VaultUserPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <div>
      <Link href="/vault" className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="link-back-vault"><Icon icon="lucide:arrow-left" className="h-4 w-4" />Vault</Link>
      <VaultLibraryPanel key={id} userId={id} as="h1" />
    </div>
  );
}

/** Today's flat list: every user's bookmarks, newest first. Loading it is audit-logged as view_all_bookmarks. */
function VaultEveryonePanel() {
  const { data, isLoading, isError, refetch } = useListVaultBookmarks();
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const list = (data ?? []).filter((b) =>
    !needle || `${b.title} ${b.url} ${b.ownerEmail} ${b.ownerName ?? ""} ${b.groupName ?? ""}`.toLowerCase().includes(needle),
  );
  return (
    <div>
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
              {b.ownerEmail
                ? <Link href={`/vault/bookmarks/${b.ownerId}`} className="hidden max-w-[14rem] truncate text-xs text-muted-foreground hover:text-foreground sm:block" data-testid={`link-vault-owner-${b.id}`}>{b.ownerName ?? b.ownerEmail}</Link>
                : <span className="hidden max-w-[14rem] truncate text-xs text-muted-foreground sm:block" title={b.ownerId}>Unknown user</span>}
              <span className="w-24 text-right text-xs text-muted-foreground">{ago(b.createdAt)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const byName = (a: VaultUser, b: VaultUser) => (a.name ?? a.email).localeCompare(b.name ?? b.email, undefined, { sensitivity: "base" });

function PersonRow({ u, active }: { u: VaultUser; active: boolean }) {
  return (
    <Link href={`/vault/bookmarks/${u.id}`} aria-current={active ? "page" : undefined} className={cn("flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition hover:bg-primary/5", active && "bg-primary/10")} data-testid={`row-vault-person-${u.id}`}>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{u.name ?? u.email}</div>
        {u.name && <div className="truncate text-xs text-muted-foreground">{u.email}</div>}
      </div>
      {!u.activated && <Pill className="bg-dawn/14 text-dawn">not activated</Pill>}
      <div className="shrink-0 text-right text-xs text-muted-foreground"><div className="font-mono">{u.dialCount}</div><div>{u.lastSeenAt ? ago(u.lastSeenAt) : "—"}</div></div>
    </Link>
  );
}

function PeoplePane({ selected, q, setQ }: { selected?: string; q: string; setQ: (v: string) => void }) {
  const users = useListVaultUsers();
  const needle = q.trim().toLowerCase();
  const list = useMemo(
    () => (users.data ?? []).filter((u) => !needle || `${u.name ?? ""} ${u.email}`.toLowerCase().includes(needle)).sort(byName),
    [users.data, needle],
  );
  const totalLinks = (users.data ?? []).reduce((n, u) => n + u.dialCount, 0);
  return (
    <aside className={cn("md:sticky md:top-20 md:self-start lg:top-4", selected && "hidden md:block")}>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a person" aria-label="Find a person" className="mb-3" data-testid="input-vault-people-filter" />
      {users.isError ? <ErrorState onRetry={() => users.refetch()} /> : users.isLoading ? <RowSkeletons n={5} /> : (
        <nav aria-label="People" className="glass rounded-2xl p-1.5 md:max-h-[calc(100dvh-14rem)] md:overflow-y-auto">
          <Link href="/vault/bookmarks/everyone" aria-current={selected === "everyone" ? "page" : undefined} className={cn("flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition hover:bg-primary/5", selected === "everyone" && "bg-primary/10")} data-testid="row-vault-everyone">
            <Icon icon="lucide:users" className="h-4 w-4 shrink-0" />Everyone · {totalLinks.toLocaleString()} links
          </Link>
          {list.map((u) => <PersonRow key={u.id} u={u} active={selected === u.id} />)}
          {list.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">No people match.</p>}
        </nav>
      )}
    </aside>
  );
}

export function VaultBookmarksPage() {
  const { sel } = useParams<{ sel?: string }>();
  const [q, setQ] = useState("");
  return (
    <div>
      <PageHeader eyebrow="Platform" title="All bookmarks" sub="Pick a person to see how they organized their bookmarks. Every library you open is recorded in the audit log." />
      <VaultNav />
      <div className="grid gap-6 md:grid-cols-[17rem_minmax(0,1fr)]">
        <PeoplePane selected={sel} q={q} setQ={setQ} />
        <section className={cn("min-w-0", !sel && "hidden md:block")}>
          {sel && <Link href="/vault/bookmarks" className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground md:hidden" data-testid="link-vault-people-back"><Icon icon="lucide:arrow-left" className="h-4 w-4" />People</Link>}
          {!sel ? <p className="glass rounded-2xl p-6 text-sm text-muted-foreground" data-testid="text-vault-pick-person">Pick a person to see their bookmarks. Each library you open is recorded in the audit log.</p>
            : sel === "everyone" ? <VaultEveryonePanel />
            : <VaultLibraryPanel key={sel} userId={sel} />}
        </section>
      </div>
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

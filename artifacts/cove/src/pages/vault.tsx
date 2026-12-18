import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "wouter";
import { Icon } from "@iconify/react";
import {
  useGetVaultOverview, useListVaultUsers, useGetVaultUserLibrary, getGetVaultUserLibraryQueryKey, useListVaultAudit, useListVaultBookmarks, type Dial, type VaultUser,
} from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { ErrorState, Favicon, PageHeader, Pill, RowSkeletons, StatCard } from "@/components/common";
import { ago } from "@/lib/cove";
import { openLinkInSafariApp } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { arrangeLibrary, initialsOf, type GroupSection } from "@/lib/vault-library";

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

function Avatar({ name, email, size = "sm" }: { name: string | null; email: string; size?: "sm" | "lg" }) {
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-full bg-primary/12 font-semibold text-primary", size === "lg" ? "h-12 w-12 text-base" : "h-9 w-9 text-xs")}>
      {initialsOf(name, email)}
    </span>
  );
}

function LibraryRow({ d }: { d: Dial }) {
  return (
    <a href={d.url} target="_blank" rel="noopener noreferrer" onClick={(e) => openLinkInSafariApp(e, d.url)} className="group/row flex items-center gap-3 border-b border-border/50 px-4 py-2.5 text-sm transition-colors last:border-0 hover:bg-primary/5 focus-visible:bg-primary/5 focus-visible:outline-none" data-testid={`row-vault-library-dial-${d.id}`}>
      <Favicon url={d.faviconUrl} domain={d.domain} className="h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium transition-colors group-hover/row:text-primary">{d.title || d.url}</div>
        <div className="truncate text-xs text-muted-foreground">{d.domain}</div>
      </div>
      <Icon icon="lucide:arrow-up-right" className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/row:opacity-100 sm:block" />
      <span className="shrink-0 whitespace-nowrap text-right text-xs text-muted-foreground">{ago(d.createdAt)}</span>
    </a>
  );
}

function LibraryGroup({ s }: { s: GroupSection }) {
  const { group: g, dials } = s;
  return (
    <div className="glass overflow-hidden rounded-2xl" data-testid={`vault-library-group-${g.id}`}>
      <div className="flex flex-wrap items-center gap-2 border-b border-border/50 px-4 py-2.5 last:border-0">
        <Icon icon={g.icon ?? "lucide:folder"} className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate font-medium">{g.name}</span>
        <span className="rounded-full bg-secondary px-1.5 font-mono text-[11px] text-muted-foreground">{dials.length}</span>
        {g.isLocked && <Pill icon="lucide:lock" className="bg-dawn/14 text-dawn">locked</Pill>}
        {g.shareEnabled && <Pill icon="lucide:share-2">shared</Pill>}
      </div>
      {dials.map((d) => <LibraryRow key={d.id} d={d} />)}
    </div>
  );
}

function LibrarySection({ testId, icon, title, meta, children }: { testId: string; icon?: string | null; title: string; meta?: string; children: ReactNode }) {
  return (
    <section data-testid={testId}>
      <h3 className="mb-2.5 flex items-center gap-2 px-1 text-sm font-semibold">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Icon icon={icon ?? "lucide:layers"} className="h-3.5 w-3.5" /></span>
        <span className="min-w-0 truncate">{title}</span>
        {meta && <span className="font-normal text-muted-foreground">{meta}</span>}
      </h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

const count = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? "" : "s"}`;

function LibraryHeader({ user, as: Heading }: { user: VaultUser; as: "h1" | "h2" }) {
  return (
    <div className="glass mb-5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl p-4">
      <Avatar name={user.name} email={user.email} size="lg" />
      <div className="min-w-0 flex-1 basis-56">
        <Heading className="truncate font-display text-xl font-semibold leading-tight">{user.name ?? user.email}</Heading>
        {user.name && <div className="truncate text-sm text-muted-foreground">{user.email}</div>}
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <span>{count(user.dialCount, "bookmark")}</span>
          <span>{count(user.groupCount, "group")}</span>
          <span>Joined {ago(user.createdAt)}</span>
          <span>Last seen {ago(user.lastSeenAt)}</span>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs text-muted-foreground" title="View-only access to this person's library." data-testid="text-access-logged">
          <Icon icon="lucide:eye" className="h-3.5 w-3.5" />Read-only
        </span>
        <CopyResetLink email={user.email} />
      </div>
    </div>
  );
}

/** Same shape as the loaded library, with a floor on its height so the page never collapses (and yanks the scroll) while a person loads. */
function LibrarySkeleton() {
  return (
    <div className="min-h-[70vh] space-y-6" aria-hidden data-testid="vault-library-loading">
      <div className="shimmer h-9 max-w-sm rounded-md bg-muted" />
      {[0, 1].map((i) => (
        <div key={i}>
          <div className="shimmer mb-2.5 h-5 w-32 rounded bg-muted" />
          <div className="glass overflow-hidden rounded-2xl">
            {Array.from({ length: 4 }).map((_, k) => (
              <div key={k} className="flex items-center gap-3 border-b border-border/50 px-4 py-3 last:border-0">
                <div className="shimmer h-4 w-4 shrink-0 rounded-sm bg-muted" />
                <div className="flex-1 space-y-1.5"><div className="shimmer h-3.5 w-2/3 rounded bg-muted" /><div className="shimmer h-3 w-1/4 rounded bg-muted" /></div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * One person's library, read-only, laid out as they organized it: workspace → group, then Inbox. Opening it is audit-logged by the API.
 * `known` is their row from the people list, so the header shows at once while the library itself loads.
 */
function VaultLibraryPanel({ userId, known, as = "h2" }: { userId: string; known?: VaultUser; as?: "h1" | "h2" }) {
  const { data, isError, refetch } = useGetVaultUserLibrary(userId, { query: { enabled: !!userId, queryKey: getGetVaultUserLibraryQueryKey(userId) } });
  const [q, setQ] = useState("");
  const arranged = useMemo(() => (data ? arrangeLibrary(data, q) : null), [data, q]);
  if (isError) return <ErrorState onRetry={() => refetch()} message="We couldn't open that person's library." />;
  const user = data?.user ?? known;
  return (
    <div>
      {user ? <LibraryHeader user={user} as={as} /> : <div className="shimmer mb-5 h-[106px] rounded-2xl bg-muted" />}
      {!data || !arranged ? <LibrarySkeleton /> : (
        <div className="animate-in fade-in-0 duration-200">
          <div className="relative mb-5 max-w-sm">
            <Icon icon="lucide:search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter this library" aria-label="Filter this library" className="pl-9" data-testid="input-vault-library-filter" />
          </div>
          {data.dials.length === 0 && <p className="glass mb-5 rounded-2xl p-4 text-sm text-muted-foreground" data-testid="text-vault-library-empty">No bookmarks yet.</p>}
          {data.dials.length > 0 && q.trim() !== "" && arranged.matchCount === 0 && <p className="glass mb-5 rounded-2xl p-4 text-sm text-muted-foreground">No bookmarks match.</p>}
          <div className="space-y-7">
            {arranged.sections.map(({ workspace: w, groups }) => (
              <LibrarySection key={w.id} testId={`vault-library-section-${w.id}`} icon={w.icon} title={w.name} meta={`${count(groups.length, "group")} · ${count(groups.reduce((n, s) => n + s.dials.length, 0), "bookmark")}`}>
                {groups.length === 0 ? <p className="px-1 text-sm text-muted-foreground">No groups yet.</p> : groups.map((s) => <LibraryGroup key={s.group.id} s={s} />)}
              </LibrarySection>
            ))}
            {arranged.inbox.length > 0 && (
              <LibrarySection testId="vault-library-inbox" icon="lucide:inbox" title="Inbox" meta={`${arranged.inbox.length.toLocaleString()} not yet sorted`}>
                <div className="glass overflow-hidden rounded-2xl">{arranged.inbox.map((d) => <LibraryRow key={d.id} d={d} />)}</div>
              </LibrarySection>
            )}
            {(arranged.other.groups.length > 0 || arranged.other.dials.length > 0) && (
              <LibrarySection testId="vault-library-other" icon="lucide:circle-help" title="Other" meta="no workspace or group found">
                {arranged.other.groups.map((s) => <LibraryGroup key={s.group.id} s={s} />)}
                {arranged.other.dials.length > 0 && <div className="glass overflow-hidden rounded-2xl">{arranged.other.dials.map((d) => <LibraryRow key={d.id} d={d} />)}</div>}
              </LibrarySection>
            )}
          </div>
          {data.collections.length > 0 && (
            <div className="mt-7">
              <div className="eyebrow mb-2">Collections</div>
              <div className="flex flex-wrap gap-2">{data.collections.map((c) => <Pill key={c.id} className="bg-primary/10 text-primary" icon="lucide:layers">{c.name} · {c.dialCount}</Pill>)}</div>
            </div>
          )}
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

/** Today's flat list: every user's bookmarks, newest first. */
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
                <a href={b.url} target="_blank" rel="noopener noreferrer" onClick={(e) => openLinkInSafariApp(e, b.url)} className="block truncate font-medium hover:text-primary">{b.title || b.url}</a>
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
    <Link href={`/vault/bookmarks/${u.id}`} aria-current={active ? "page" : undefined} className={cn("flex items-center gap-3 rounded-xl px-2.5 py-2 text-sm transition-colors hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40", active && "bg-primary/10 ring-1 ring-primary/20")} data-testid={`row-vault-person-${u.id}`}>
      <Avatar name={u.name} email={u.email} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{u.name ?? u.email}</div>
        <div className="truncate text-xs text-muted-foreground">{u.name ? u.email : `Last seen ${ago(u.lastSeenAt)}`}</div>
      </div>
      {!u.activated && <Pill className="bg-dawn/14 text-dawn">not activated</Pill>}
      <div className="shrink-0 text-right text-xs text-muted-foreground"><div className="font-mono text-foreground/80">{u.dialCount}</div><div>{u.lastSeenAt ? ago(u.lastSeenAt) : "—"}</div></div>
    </Link>
  );
}

type UsersQuery = { data: VaultUser[] | undefined; isLoading: boolean; isError: boolean; refetch: () => unknown };

function PeoplePane({ users, selected, q, setQ }: { users: UsersQuery; selected?: string; q: string; setQ: (v: string) => void }) {
  const needle = q.trim().toLowerCase();
  const list = useMemo(
    () => [...(users.data ?? [])].filter((u) => !needle || `${u.name ?? ""} ${u.email}`.toLowerCase().includes(needle)).sort(byName),
    [users.data, needle],
  );
  const totalLinks = (users.data ?? []).reduce((n, u) => n + u.dialCount, 0);
  return (
    <aside className={cn("md:sticky md:top-20 md:self-start lg:top-4", selected && "hidden md:block")}>
      <div className="relative mb-3">
        <Icon icon="lucide:search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a person" aria-label="Find a person" className="pl-9" data-testid="input-vault-people-filter" />
      </div>
      {users.isError ? <ErrorState onRetry={() => users.refetch()} /> : users.isLoading ? <RowSkeletons n={5} /> : (
        <nav aria-label="People" className="glass rounded-2xl p-1.5 md:max-h-[calc(100dvh-14rem)] md:overflow-y-auto">
          <Link href="/vault/bookmarks/everyone" aria-current={selected === "everyone" ? "page" : undefined} className={cn("flex items-center gap-3 rounded-xl px-2.5 py-2 text-sm font-medium transition-colors hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40", selected === "everyone" && "bg-primary/10 ring-1 ring-primary/20")} data-testid="row-vault-everyone">
            <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-secondary text-muted-foreground"><Icon icon="lucide:users" className="h-4 w-4" /></span>
            Everyone · {totalLinks.toLocaleString()} links
          </Link>
          {list.map((u) => <PersonRow key={u.id} u={u} active={selected === u.id} />)}
          {list.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">No people match.</p>}
        </nav>
      )}
    </aside>
  );
}

/**
 * Chrome's scroll anchoring nudges the page by the height difference when a person's skeleton is swapped for their library
 * (the pick shrinks the page, then it grows). It only takes effect on the root scroller, so it is switched off there while this page is open.
 */
function useNoScrollAnchoring() {
  useEffect(() => {
    const root = document.documentElement;
    root.style.overflowAnchor = "none";
    return () => { root.style.overflowAnchor = ""; };
  }, []);
}

export function VaultBookmarksPage() {
  useNoScrollAnchoring();
  const { sel } = useParams<{ sel?: string }>();
  const users = useListVaultUsers();
  const [q, setQ] = useState("");
  const paneRef = useRef<HTMLElement>(null);
  // Picking someone while scrolled down: bring the top of their library into view (the people pane is sticky, so it stays put). Never scrolls down from the top.
  useEffect(() => {
    const el = paneRef.current;
    if (sel && el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
  }, [sel]);
  return (
    <div>
      <PageHeader eyebrow="Platform" title="All bookmarks" sub="Pick a person to see how they organized their bookmarks." />
      <VaultNav />
      <div className="grid gap-6 md:grid-cols-[17rem_minmax(0,1fr)]">
        <PeoplePane users={users} selected={sel} q={q} setQ={setQ} />
        <section ref={paneRef} className={cn("min-w-0 scroll-mt-20 lg:scroll-mt-4", !sel && "hidden md:block")}>
          {sel && <Link href="/vault/bookmarks" className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground md:hidden" data-testid="link-vault-people-back"><Icon icon="lucide:arrow-left" className="h-4 w-4" />People</Link>}
          {!sel ? (
            <div className="glass flex items-center gap-3 rounded-2xl p-6 text-sm text-muted-foreground" data-testid="text-vault-pick-person"><Icon icon="lucide:user-search" className="h-5 w-5 shrink-0" />Pick a person to see their bookmarks.</div>
          ) : sel === "everyone" ? <VaultEveryonePanel />
            : <VaultLibraryPanel key={sel} userId={sel} known={users.data?.find((u) => u.id === sel)} />}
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

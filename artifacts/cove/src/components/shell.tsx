import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Icon } from "@iconify/react";
import { AnimatePresence, motion } from "framer-motion";
import { useAccount, useSignOut } from "@/lib/auth";
import { useGetMe, useListDials, getListDialsQueryKey } from "@workspace/api-client-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { SpotlightDialog } from "@/components/spotlight";
import { GO_TO, ShortcutsDialog } from "@/components/shortcuts";
import { Onboarding } from "@/components/onboarding";
import { OfflineBanner } from "@/components/offline-banner";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { useWorkspaceAutoSwitch } from "@/lib/workspaces";
import { isTypingTarget } from "@/lib/links";
import { CoveMark, CoveWordmark } from "@/components/common";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { AddDialDialog, DialDrawer } from "@/components/dial-dialogs";

function useMedia(query: string) {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const fn = () => setOn(m.matches);
    m.addEventListener("change", fn);
    return () => m.removeEventListener("change", fn);
  }, [query]);
  return on;
}
import { BackgroundLayer } from "@/lib/appearance";
import { BASE } from "@/lib/cove";
import { cn } from "@/lib/utils";
import { usePillTransition } from "@/lib/pill-motion";

const MAIN = [
  { href: "/home", label: "Home", icon: "lucide:layout-grid" },
  { href: "/inbox", label: "Inbox", icon: "lucide:inbox" },
  { href: "/library", label: "Library", icon: "lucide:library-big" },
  { href: "/collections", label: "Collections", icon: "lucide:layers" },
  { href: "/rediscover", label: "Rediscover", icon: "lucide:shell" },
  { href: "/health", label: "Health", icon: "lucide:heart-pulse" },
  { href: "/assistant", label: "Assistant", icon: "lucide:sparkles" },
];
const TOOLS = [
  { href: "/import", label: "Import & export", icon: "lucide:arrow-down-to-line" },
  { href: "/restore", label: "Restore points", icon: "lucide:history" },
];

const INBOX_PARAMS = { inbox: true, limit: 1 };
function InboxCount() {
  const { data } = useListDials(INBOX_PARAMS, { query: { queryKey: getListDialsQueryKey(INBOX_PARAMS), refetchInterval: 60_000 } });
  if (!data?.total) return null;
  return <span className="relative z-10 ml-auto rounded-full bg-primary/15 px-1.5 font-mono text-[10px] font-semibold text-primary" data-testid="text-inbox-count">{data.total}</span>;
}

function NavItem({ href, label, icon, onNav }: { href: string; label: string; icon: string; onNav?: () => void }) {
  const [loc] = useLocation();
  const pillTransition = usePillTransition();
  const active = loc === href || loc.startsWith(href + "/");
  return (
    <Link
      href={href}
      onClick={onNav}
      className={cn("group relative flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors", active ? "text-foreground" : "text-sidebar-foreground/75 hover:text-foreground")}
      data-testid={`link-nav-${label.toLowerCase().replace(/\W+/g, "-")}`}
    >
      {active && <motion.span layoutId="nav-pill" className="absolute inset-0 z-0 rounded-xl bg-card shadow-sm ring-1 ring-border/70" transition={pillTransition} data-testid="pill-indicator-nav" />}
      <Icon icon={icon} className={cn("relative z-10 h-[18px] w-[18px] transition-transform group-hover:scale-110", active && "text-primary")} />
      <span className="relative z-10" data-testid={`text-nav-label-${label.toLowerCase().replace(/\W+/g, "-")}`}>{label}</span>
      {href === "/inbox" && <InboxCount />}
    </Link>
  );
}

function AccountMenu({ compact }: { compact?: boolean }) {
  const user = useAccount();
  const signOut = useSignOut();
  const { data: me } = useGetMe();
  const [, setLoc] = useLocation();
  const name = user.name || me?.name || "You";
  const initials = name.split(/\s+/).map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn("flex w-full items-center gap-2.5 rounded-xl p-2 text-left transition hover:bg-card/70", compact && "w-auto")} data-testid="button-account">
        <Avatar className="h-8 w-8 ring-2 ring-card">
          <AvatarImage src={user.imageUrl ?? me?.imageUrl ?? undefined} />
          <AvatarFallback className="bg-gradient-to-br from-primary/30 to-dawn/40 text-xs font-semibold">{initials}</AvatarFallback>
        </Avatar>
        {!compact && (
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium">{name}</div>
            <div className="truncate text-[11px] text-muted-foreground">{me?.email}</div>
          </div>
        )}
        {!compact && <Icon icon="lucide:chevrons-up-down" className="h-4 w-4 text-muted-foreground" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="glass-strong w-56 rounded-xl">
        <DropdownMenuLabel className="font-normal">
          <div className="text-sm font-medium">{name}</div>
          <div className="text-xs text-muted-foreground">{me?.email}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => setLoc("/settings")} data-testid="menu-settings"><Icon icon="lucide:settings-2" />Settings</DropdownMenuItem>
        {me?.isSuperadmin && (
          <>
            <DropdownMenuItem onClick={() => setLoc("/vault")} data-testid="menu-vault"><Icon icon="lucide:vault" />Vault</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setLoc("/vault/bookmarks")} data-testid="menu-vault-bookmarks"><Icon icon="lucide:bookmark" />All bookmarks</DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => signOut({ redirectUrl: BASE || "/" })} data-testid="menu-signout"><Icon icon="lucide:log-out" />Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SidebarBody({ onSpotlight, onNav, themeOpen, setThemeOpen }: { onSpotlight: () => void; onNav?: () => void; themeOpen?: boolean; setThemeOpen?: (o: boolean) => void }) {
  const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
  return (
    <div className="flex h-full flex-col gap-1 px-3 pb-3 pt-5">
      <Link href="/home" onClick={onNav} className="mb-5 flex items-center gap-2.5 px-2" data-testid="link-logo">
        <CoveMark size={30} />
        <CoveWordmark className="text-[21px]" />
      </Link>
      <WorkspaceSwitcher onNav={onNav} />
      <button onClick={onSpotlight} className="glass mb-4 flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] text-muted-foreground transition hover:text-foreground" data-testid="button-open-spotlight">
        <Icon icon="lucide:search" className="h-4 w-4" />
        <span className="flex-1 text-left">Search or jump to…</span>
        <kbd className="rounded-md border bg-card/60 px-1.5 font-mono text-[10px]">{isMac ? "⌘" : "Ctrl"} K</kbd>
      </button>
      {/* isolate: the sliding highlight sits below the labels of every item it passes, never above them. */}
      <div className="isolate flex flex-col gap-1">
        {MAIN.map((n) => <NavItem key={n.href} {...n} onNav={onNav} />)}
        <div className="eyebrow mb-1 mt-6 px-3">Harbor</div>
        {TOOLS.map((n) => <NavItem key={n.href} {...n} onNav={onNav} />)}
      </div>
      <div className="mt-auto flex items-center gap-1 pt-4">
        <div className="min-w-0 flex-1"><AccountMenu /></div>
        {setThemeOpen && <ThemeSwitcher open={!!themeOpen} onOpenChange={setThemeOpen} side="top" align="end" />}
      </div>
      <p className="flex items-center justify-center gap-1 pt-3 text-[11px] text-muted-foreground" data-testid="text-made-with-love">
        Made with
        <span className="heartbeat inline-flex text-dawn" aria-hidden="true" data-testid="icon-heart"><Icon icon="lucide:heart" className="h-3 w-3 fill-current" /></span>
        <span className="sr-only">love</span>
        by Zoho &amp; Dwai
      </p>
    </div>
  );
}

const BOTTOM = [
  { href: "/home", label: "Home", icon: "lucide:layout-grid" },
  { href: "/inbox", label: "Inbox", icon: "lucide:inbox" },
  { href: "/library", label: "Library", icon: "lucide:library-big" },
  { href: "/collections", label: "Collections", icon: "lucide:layers" },
];

/** Phone navigation: a floating glass bar plus a Material-style add button. */
function BottomBar({ onMore, onAdd }: { onMore: () => void; onAdd: () => void }) {
  const [loc] = useLocation();
  return (
    <>
      <button
        onClick={onAdd}
        className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 z-30 grid h-14 w-14 place-items-center rounded-[18px] bg-primary text-primary-foreground shadow-[0_10px_24px_-8px_hsl(var(--primary))] transition active:scale-95 lg:hidden"
        aria-label="Save a link"
        data-testid="button-fab-add"
      >
        <Icon icon="lucide:plus" className="h-6 w-6" />
      </button>
      <nav className="glass-strong fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 flex items-center justify-around rounded-[26px] px-1 py-1.5 lg:hidden" aria-label="Main">
        {BOTTOM.map((n) => {
          const active = loc === n.href || loc.startsWith(n.href + "/");
          return (
            <Link key={n.href} href={n.href} className={cn("flex flex-col items-center gap-0.5 rounded-2xl px-3 py-1 text-[10.5px] font-medium transition", active ? "text-primary" : "text-muted-foreground")} aria-current={active ? "page" : undefined} data-testid={`link-bottom-${n.label.toLowerCase()}`}>
              <span className={cn("grid h-7 w-12 place-items-center rounded-full transition", active && "bg-primary/12")}><Icon icon={n.icon} className="h-[18px] w-[18px]" /></span>
              {n.label}
            </Link>
          );
        })}
        <button onClick={onMore} className="flex flex-col items-center gap-0.5 rounded-2xl px-3 py-1 text-[10.5px] font-medium text-muted-foreground" data-testid="button-bottom-more">
          <span className="grid h-7 w-12 place-items-center rounded-full"><Icon icon="lucide:menu" className="h-[18px] w-[18px]" /></span>
          More
        </button>
      </nav>
    </>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [spot, setSpot] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [keys, setKeys] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [loc, setLoc] = useLocation();
  const goPending = useRef(0);
  const isDesktopWidth = useMedia("(min-width: 1024px)");
  useWorkspaceAutoSwitch(true);

  const addLink = () => {
    // Home opens its own dialog so the link lands in the open group.
    if (loc === "/home") window.dispatchEvent(new Event("cove:add"));
    else setAddOpen(true);
  };

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSpot((s) => !s);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (document.querySelector("[role=dialog]")) return;
      const k = e.key.toLowerCase();
      // "G then letter" navigation: the second key must follow within 1.2s.
      if (goPending.current && Date.now() - goPending.current < 1200 && GO_TO[k]) {
        e.preventDefault();
        goPending.current = 0;
        setLoc(GO_TO[k].href);
        return;
      }
      goPending.current = 0;
      if (k === "g") { goPending.current = Date.now(); return; }
      if (e.key === "?") { e.preventDefault(); setKeys(true); return; }
      if (k === "t") { e.preventDefault(); setThemeOpen((o) => !o); return; }
      if (e.key === "/") {
        e.preventDefault();
        const el = document.getElementById("page-search") as HTMLInputElement | null;
        if (el) el.focus();
        else setSpot(true);
      }
    };
    const search = () => setSpot(true);
    window.addEventListener("keydown", on);
    window.addEventListener("cove:search", search);
    return () => { window.removeEventListener("keydown", on); window.removeEventListener("cove:search", search); };
  }, [setLoc]);

  return (
    <div className="grain relative min-h-[100dvh]">
      <BackgroundLayer />
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[248px] border-r border-sidebar-border/70 bg-sidebar/50 backdrop-blur-2xl lg:block">
        <SidebarBody onSpotlight={() => setSpot(true)} themeOpen={isDesktopWidth && themeOpen} setThemeOpen={setThemeOpen} />
      </aside>
      <header className="sticky top-0 z-20 flex items-center gap-2 px-4 pb-2 pt-[calc(0.75rem+env(safe-area-inset-top))] backdrop-blur-xl lg:hidden">
        <Link href="/home" className="flex items-center gap-2" data-testid="link-mobile-logo">
          <CoveMark size={26} />
          <CoveWordmark className="text-[19px]" />
        </Link>
        <button onClick={() => setSpot(true)} className="glass ml-auto grid h-9 w-9 place-items-center rounded-full" aria-label="Search" data-testid="button-mobile-spotlight"><Icon icon="lucide:search" className="h-4 w-4" /></button>
        <ThemeSwitcher
          open={!isDesktopWidth && themeOpen}
          onOpenChange={setThemeOpen}
          side="bottom"
          align="end"
          trigger={<button className="glass grid h-9 w-9 place-items-center rounded-full" aria-label="Theme" data-testid="button-mobile-theme"><Icon icon="lucide:sun-moon" className="h-4 w-4" /></button>}
        />
        <AccountMenu compact />
      </header>
      <Sheet open={mobileNav} onOpenChange={setMobileNav}>
        <SheetContent side="left" className="w-[270px] bg-sidebar/95 p-0 backdrop-blur-xl">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SidebarBody onSpotlight={() => { setMobileNav(false); setSpot(true); }} onNav={() => setMobileNav(false)} />
        </SheetContent>
      </Sheet>
      {/* Bottom padding clears the floating "+" button (top edge ≈ 8.75rem) and the bottom nav. */}
      <main className="relative z-10 pb-[calc(10rem+env(safe-area-inset-bottom))] lg:pl-[248px] lg:pb-0">
        <OfflineBanner />
        {/* No AnimatePresence "wait" exit: it could stall at opacity 0 and leave a page blank until reload. */}
        <motion.div
          key={loc.split("/")[1]}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
          className="mx-auto w-full max-w-[1440px] px-4 py-6 md:px-8 md:py-10"
        >
          {children}
        </motion.div>
      </main>
      <BottomBar onMore={() => setMobileNav(true)} onAdd={addLink} />
      <AddDialDialog open={addOpen} onOpenChange={setAddOpen} groupId={localStorage.getItem("cove.activeGroup") || undefined} />
      <SpotlightDialog
        open={spot}
        onOpenChange={setSpot}
        onShortcuts={() => setKeys(true)}
        onNavigate={setLoc}
        onAddLink={addLink}
        onEdit={setEditId}
      />
      <DialDrawer id={editId} onOpenChange={(o) => { if (!o) setEditId(null); }} />
      <ShortcutsDialog open={keys} onOpenChange={setKeys} />
      <Onboarding />
    </div>
  );
}

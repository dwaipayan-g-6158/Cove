import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Icon } from "@iconify/react";
import { AnimatePresence, motion } from "framer-motion";
import { useClerk, useUser } from "@clerk/react";
import { useGetMe, useListDials, getListDialsQueryKey } from "@workspace/api-client-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { SpotlightDialog } from "@/components/spotlight";
import { GO_TO, ShortcutsDialog } from "@/components/shortcuts";
import { Onboarding } from "@/components/onboarding";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { useWorkspaceAutoSwitch } from "@/lib/workspaces";
import { isTypingTarget } from "@/lib/links";
import { CoveMark } from "@/components/common";
import { BackgroundLayer } from "@/lib/appearance";
import { BASE } from "@/lib/cove";
import { cn } from "@/lib/utils";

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
  { href: "/settings", label: "Settings", icon: "lucide:settings-2" },
];

const INBOX_PARAMS = { inbox: true, limit: 1 };
function InboxCount() {
  const { data } = useListDials(INBOX_PARAMS, { query: { queryKey: getListDialsQueryKey(INBOX_PARAMS), refetchInterval: 60_000 } });
  if (!data?.total) return null;
  return <span className="relative ml-auto rounded-full bg-primary/15 px-1.5 font-mono text-[10px] font-semibold text-primary" data-testid="text-inbox-count">{data.total}</span>;
}

function NavItem({ href, label, icon, onNav }: { href: string; label: string; icon: string; onNav?: () => void }) {
  const [loc] = useLocation();
  const active = loc === href || loc.startsWith(href + "/");
  return (
    <Link
      href={href}
      onClick={onNav}
      className={cn("group relative flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors", active ? "text-foreground" : "text-sidebar-foreground/75 hover:text-foreground")}
      data-testid={`link-nav-${label.toLowerCase().replace(/\W+/g, "-")}`}
    >
      {active && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-xl bg-card shadow-sm ring-1 ring-border/70" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
      <Icon icon={icon} className={cn("relative h-[18px] w-[18px] transition-transform group-hover:scale-110", active && "text-primary")} />
      <span className="relative">{label}</span>
      {href === "/inbox" && <InboxCount />}
    </Link>
  );
}

function AccountMenu({ compact }: { compact?: boolean }) {
  const { user } = useUser();
  const { signOut } = useClerk();
  const { data: me } = useGetMe();
  const [, setLoc] = useLocation();
  const name = user?.fullName || me?.name || user?.primaryEmailAddress?.emailAddress || "You";
  const initials = name.split(/\s+/).map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn("flex w-full items-center gap-2.5 rounded-xl p-2 text-left transition hover:bg-card/70", compact && "w-auto")} data-testid="button-account">
        <Avatar className="h-8 w-8 ring-2 ring-card">
          <AvatarImage src={user?.imageUrl ?? me?.imageUrl ?? undefined} />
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
        <DropdownMenuItem onClick={() => setLoc("/settings#invites")} data-testid="menu-invites"><Icon icon="lucide:mail-plus" />Invite someone</DropdownMenuItem>
        {me?.isSuperadmin && (
          <DropdownMenuItem onClick={() => setLoc("/vault")} data-testid="menu-vault"><Icon icon="lucide:vault" />Vault</DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => signOut({ redirectUrl: BASE || "/" })} data-testid="menu-signout"><Icon icon="lucide:log-out" />Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SidebarBody({ onSpotlight, onNav }: { onSpotlight: () => void; onNav?: () => void }) {
  const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
  return (
    <div className="flex h-full flex-col gap-1 p-3">
      <Link href="/home" onClick={onNav} className="mb-4 flex items-center gap-2.5 px-2 pt-2" data-testid="link-logo">
        <CoveMark size={30} />
        <span className="font-display text-xl font-semibold">Cove</span>
      </Link>
      <WorkspaceSwitcher onNav={onNav} />
      <button onClick={onSpotlight} className="glass mb-4 flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] text-muted-foreground transition hover:text-foreground" data-testid="button-open-spotlight">
        <Icon icon="lucide:search" className="h-4 w-4" />
        <span className="flex-1 text-left">Spotlight</span>
        <kbd className="rounded-md border bg-card/60 px-1.5 font-mono text-[10px]">{isMac ? "⌘" : "Ctrl"} K</kbd>
      </button>
      {MAIN.map((n) => <NavItem key={n.href} {...n} onNav={onNav} />)}
      <div className="eyebrow mb-1 mt-6 px-3">Harbor</div>
      {TOOLS.map((n) => <NavItem key={n.href} {...n} onNav={onNav} />)}
      <div className="mt-auto pt-4"><AccountMenu /></div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [spot, setSpot] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [keys, setKeys] = useState(false);
  const [loc, setLoc] = useLocation();
  const goPending = useRef(0);
  useWorkspaceAutoSwitch(true);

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
      if (e.key === "/") {
        e.preventDefault();
        const el = document.getElementById("page-search") as HTMLInputElement | null;
        if (el) el.focus();
        else setSpot(true);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [setLoc]);

  return (
    <div className="grain relative min-h-[100dvh]">
      <BackgroundLayer />
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[244px] border-r border-sidebar-border/60 bg-sidebar/55 backdrop-blur-2xl lg:block">
        <SidebarBody onSpotlight={() => setSpot(true)} />
      </aside>
      <header className="glass sticky top-0 z-20 flex items-center gap-2 rounded-none border-x-0 border-t-0 px-4 py-2.5 lg:hidden">
        <button onClick={() => setMobileNav(true)} className="rounded-lg p-1.5 hover:bg-muted" data-testid="button-mobile-nav"><Icon icon="lucide:menu" className="h-5 w-5" /></button>
        <CoveMark size={24} />
        <span className="font-display font-semibold">Cove</span>
        <button onClick={() => setSpot(true)} className="ml-auto rounded-lg p-1.5 hover:bg-muted" data-testid="button-mobile-spotlight"><Icon icon="lucide:search" className="h-5 w-5" /></button>
        <AccountMenu compact />
      </header>
      <Sheet open={mobileNav} onOpenChange={setMobileNav}>
        <SheetContent side="left" className="w-[270px] bg-sidebar/95 p-0 backdrop-blur-xl">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SidebarBody onSpotlight={() => { setMobileNav(false); setSpot(true); }} onNav={() => setMobileNav(false)} />
        </SheetContent>
      </Sheet>
      <main className="relative z-10 lg:pl-[244px]">
        <AnimatePresence mode="wait">
          <motion.div
            key={loc.split("/")[1]}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
            className="mx-auto w-full max-w-[1440px] px-4 py-6 md:px-8 md:py-10"
          >
            {children}
          </motion.div>
        </AnimatePresence>
      </main>
      <SpotlightDialog open={spot} onOpenChange={setSpot} onShortcuts={() => setKeys(true)} />
      <ShortcutsDialog open={keys} onOpenChange={setKeys} />
      <Onboarding />
    </div>
  );
}

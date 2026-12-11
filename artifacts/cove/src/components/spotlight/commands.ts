// Spotlight commands. Pure: everything it can do is passed in, so it can be unit tested.
import { looksLikeUrl, normalizeUrl } from "./model";

export type Command = {
  id: string;
  label: string;
  hint: string;
  icon: string;
  /** Listed after the links: only useful when the links aren't what you wanted. */
  fallback?: boolean;
  /** Keep Spotlight open after running (saving a link shows a toast in place). */
  keepOpen?: boolean;
  run: () => void;
};

export type CommandContext = {
  /** The text to match: the whole query, or what follows ">" in command mode. */
  query: string;
  commandMode: boolean;
  workspaces: readonly { id: string; name: string; icon?: string | null }[];
  activeWorkspaceId?: string | null;
  themes: readonly { id: string; name: string }[];
  currentThemeId?: string | null;
  pages: readonly { href: string; label: string }[];
  /** The search finished and found nothing. */
  noResults: boolean;
  run: {
    switchWorkspace: (id: string) => void;
    setTheme: (id: string) => void;
    setMode: (mode: "dark" | "light") => void;
    saveUrl: (url: string) => void;
    webSearch: (text: string) => void;
    navigate?: (href: string) => void;
    addLink?: () => void;
    showShortcuts?: () => void;
    openMainWindow?: () => void;
    changeShortcut?: () => void;
  };
};

const PAGE_ICONS: Record<string, string> = {
  "/home": "lucide:layout-grid",
  "/inbox": "lucide:inbox",
  "/library": "lucide:library-big",
  "/collections": "lucide:layers",
  "/rediscover": "lucide:shell",
  "/health": "lucide:heart-pulse",
  "/assistant": "lucide:sparkles",
  "/settings": "lucide:settings-2",
};

const MODES = [
  ["dark", "dark mode", "lucide:moon"],
  ["light", "light mode", "lucide:sun"],
] as const;

/** Any phrase starts with the query (or contains it, for longer queries). */
function hits(ql: string, phrases: readonly string[], min = 3): boolean {
  if (ql.length < min) return false;
  return phrases.some((p) => p.startsWith(ql) || (ql.length >= 4 && p.includes(ql)));
}

export function buildCommands(ctx: CommandContext, limit = 6): Command[] {
  const ql = ctx.query.trim().toLowerCase().replace(/\s+/g, " ");
  const all = ctx.commandMode && !ql;
  if (!ql && !all) return [];
  const { run } = ctx;
  const out: Command[] = [];
  const first = ql.split(" ")[0] ?? "";
  const rest = (word: boolean) => (word ? ql.slice(first.length).replace(/^\s*(to\s+)?/, "").trim() : "");

  // Workspaces: "work", "switch", "switch to personal", "ws".
  const wsWord = first === "ws" || (first.length >= 3 && ["switch", "workspace"].some((w) => w.startsWith(first)));
  const wsRest = rest(wsWord);
  for (const w of ctx.workspaces) {
    if (w.id === ctx.activeWorkspaceId) continue;
    const name = w.name.toLowerCase();
    if (all || (wsWord ? !wsRest || name.includes(wsRest) : ql.length >= 2 && name.includes(ql))) {
      out.push({ id: `ws-${w.id}`, label: `Switch to ${w.name}`, hint: "Workspace", icon: w.icon || "lucide:house", run: () => run.switchWorkspace(w.id) });
    }
  }

  // Pages: "go library", "go to settings", or a page name ("settings").
  if (run.navigate) {
    const goWord = first === "go" || first === "goto";
    const goRest = rest(goWord);
    for (const p of ctx.pages) {
      const name = p.label.toLowerCase();
      if (all || (goWord ? !goRest || name.startsWith(goRest) : ql.length >= 2 && name.startsWith(ql))) {
        out.push({ id: `go-${p.href}`, label: `Go to ${p.label}`, hint: "Page", icon: PAGE_ICONS[p.href] ?? "lucide:arrow-right", run: () => run.navigate!(p.href) });
      }
    }
  }

  if (run.addLink && (all || hits(ql, ["new link", "add link", "add a link", "save link", "save a link"]))) {
    out.push({ id: "new-link", label: "Save a new link…", hint: "Link", icon: "lucide:plus", run: run.addLink });
  }

  // Themes: "theme", "theme bloom", or a theme's name.
  const themeWord = first.length >= 3 && ["theme", "appearance", "look"].some((w) => w.startsWith(first));
  const themeRest = rest(themeWord);
  if (!all) {
    for (const t of ctx.themes) {
      if (t.id === ctx.currentThemeId) continue;
      const name = t.name.toLowerCase();
      if ((themeWord && (!themeRest || name.includes(themeRest))) || (!themeWord && ql.length >= 3 && name.startsWith(ql))) {
        out.push({ id: `theme-${t.id}`, label: `Theme: switch to ${t.name}`, hint: "Theme", icon: "lucide:palette", run: () => run.setTheme(t.id) });
      }
    }
  }
  for (const [m, label, icon] of MODES) {
    if (all || (ql.length >= 3 && label.startsWith(ql)) || (themeWord && !!themeRest && m.startsWith(themeRest))) {
      out.push({ id: `mode-${m}`, label: `Switch to ${label}`, hint: "Theme", icon, run: () => run.setMode(m) });
    }
  }

  if (run.showShortcuts && (all || ql === "?" || (ql.length >= 3 && ["keyboard shortcuts", "hotkeys"].some((p) => p.includes(ql))))) {
    out.push({ id: "keys", label: "Keyboard shortcuts", hint: "Help", icon: "lucide:keyboard", run: run.showShortcuts });
  }

  // Desktop app (tray window) only.
  if (run.openMainWindow && (all || hits(ql, ["open cove", "cove window", "main window", "show cove"]))) {
    out.push({ id: "open-main", label: "Open the Cove window", hint: "App", icon: "lucide:app-window", run: run.openMainWindow });
  }
  if (run.changeShortcut && (all || hits(ql, ["change shortcut", "spotlight shortcut", "global shortcut", "hotkey"]))) {
    out.push({ id: "change-shortcut", label: "Change the Spotlight shortcut…", hint: "App", icon: "lucide:command", run: run.changeShortcut });
  }

  const list = out.slice(0, limit);
  if (!ctx.commandMode) {
    const text = ctx.query.trim();
    if (looksLikeUrl(text)) {
      const url = normalizeUrl(text);
      list.push({ id: "save-url", label: `Save ${text} to your Inbox`, hint: "New link", icon: "lucide:bookmark-plus", fallback: true, keepOpen: true, run: () => run.saveUrl(url) });
    }
    // Never leave a search with nothing to click: even one letter can go to the web.
    if (ctx.noResults && ql.length >= 1) {
      list.push({ id: "web", label: `Search the web for “${text}”`, hint: "Web", icon: "lucide:globe", fallback: true, run: () => run.webSearch(text) });
    }
  }
  return list;
}

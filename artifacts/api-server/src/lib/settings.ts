import { currentStore, userSettings, type SettingsPatch, type UserSettings } from "@workspace/datastore";
import { quickmlConfigured } from "./quickml";

export type { UserSettings };

export interface FocusPrefs {
  enabled: boolean;
  categories: string[];
  customSites: string[];
  schedule: { enabled: boolean; days: number[]; start: string; end: string };
}

export type ThemeId = "lagoon" | "paper" | "graphite" | "bloom" | "aurora" | "sakura" | "grove" | "contrast" | "custom";

export interface Prefs {
  themeMode: "light" | "dark" | "auto";
  themeId: ThemeId;
  themeSeed: number;
  themeSchedule: boolean;
  darkStart: string;
  darkEnd: string;
  autoContrast: boolean;
  matchIcon: boolean;
  thumbStyle: "minimal" | "soft" | "picture";
  /** How a home tile looks at rest and on hover. */
  dialStyle: "classic" | "reveal" | "badge" | "logo" | "flip" | "spotlight" | "frame";
  /** "theme" = use the theme's own colour; otherwise a legacy accent id or #hex override. */
  accent: string;
  backgroundLight: string | null;
  backgroundDark: string | null;
  backgroundOpacity: number;
  fontFamily: string;
  columns: number;
  tileSize: "sm" | "md" | "lg";
  density: "comfortable" | "compact" | "list";
  onboarded: boolean;
  compactLayout: boolean;
  sortMode: "manual" | "alpha" | "most_visited";
  showTitles: boolean;
  openInNewTab: boolean;
  /** Prefer a real browser screenshot (SmartBrowz) over the site's preview image for tile pictures. */
  realPageCapture: boolean;
  spotlightShortcut: string;
  timezone: string;
  focus: FocusPrefs;
}

export const DEFAULT_PREFS: Prefs = {
  themeMode: "auto",
  themeId: "lagoon",
  themeSeed: 268,
  themeSchedule: false,
  darkStart: "19:00",
  darkEnd: "07:00",
  autoContrast: true,
  matchIcon: true,
  thumbStyle: "minimal",
  dialStyle: "flip",
  accent: "theme",
  backgroundLight: null,
  backgroundDark: null,
  backgroundOpacity: 0.85,
  fontFamily: "Geist",
  columns: 6,
  tileSize: "md",
  density: "comfortable",
  onboarded: false,
  compactLayout: false,
  sortMode: "manual",
  showTitles: true,
  openInNewTab: true,
  realPageCapture: false,
  spotlightShortcut: "Alt+Space",
  timezone: "UTC",
  focus: {
    enabled: false,
    categories: ["social"],
    customSites: [],
    schedule: { enabled: false, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" },
  },
};

export const FOCUS_CATEGORIES: Array<{ id: string; label: string; sites: string[] }> = [
  {
    id: "social",
    label: "Social media",
    sites: ["facebook.com", "instagram.com", "x.com", "twitter.com", "tiktok.com", "reddit.com", "threads.net", "snapchat.com", "pinterest.com", "linkedin.com"],
  },
  {
    id: "video",
    label: "Video and streaming",
    sites: ["youtube.com", "netflix.com", "twitch.tv", "primevideo.com", "hotstar.com", "disneyplus.com", "hulu.com", "jiocinema.com"],
  },
  {
    id: "news",
    label: "News",
    sites: ["cnn.com", "bbc.com", "nytimes.com", "theguardian.com", "news.google.com", "ndtv.com", "timesofindia.indiatimes.com", "foxnews.com", "news.ycombinator.com"],
  },
  {
    id: "shopping",
    label: "Shopping",
    sites: ["amazon.com", "amazon.in", "flipkart.com", "ebay.com", "myntra.com", "etsy.com", "aliexpress.com", "walmart.com"],
  },
  {
    id: "games",
    label: "Games",
    sites: ["store.steampowered.com", "epicgames.com", "roblox.com", "chess.com", "lichess.org", "poki.com", "miniclip.com"],
  },
  {
    id: "chat",
    label: "Chat and messaging",
    sites: ["web.whatsapp.com", "web.telegram.org", "discord.com", "messenger.com"],
  },
];

// Settings are read on almost every request (enrichment, AI, snapshots). A short in-process cache
// skips repeat ZCQL reads; writes go through updateSettingsRow, which refreshes the entry.
const SETTINGS_TTL_MS = 15_000;
const settingsCache = new Map<string, { row: UserSettings; expiresAt: number }>();

export async function getSettingsRow(userId: string): Promise<UserSettings> {
  const hit = settingsCache.get(userId);
  if (hit && hit.expiresAt > Date.now()) return hit.row;
  const row = await userSettings.get(currentStore(), userId);
  rememberSettings(userId, row);
  return row;
}

export async function updateSettingsRow(row: UserSettings, patch: SettingsPatch): Promise<UserSettings> {
  const updated = await userSettings.update(currentStore(), row, patch);
  rememberSettings(updated.userId || row.userId, updated);
  return updated;
}

function rememberSettings(userId: string | undefined, row: UserSettings) {
  if (!userId) return;
  settingsCache.set(userId, { row, expiresAt: Date.now() + SETTINGS_TTL_MS });
  if (settingsCache.size > 5_000) for (const [k, v] of settingsCache) if (v.expiresAt <= Date.now()) settingsCache.delete(k);
}

/** Drop a user's cached settings (tests, account deletion). */
export function forgetSettings(userId: string) {
  settingsCache.delete(userId);
}

export function mergePrefs(stored: Record<string, unknown> | null | undefined): Prefs {
  const s = { ...((stored ?? {}) as Partial<Prefs>) };
  // Before themes existed every save stored accent "lagoon" (the old default). That was never a
  // deliberate override, so let the theme drive colour. Other accents stay as user overrides.
  if (s.themeId === undefined && (s.accent === undefined || s.accent === "lagoon")) s.accent = "theme";
  return {
    ...DEFAULT_PREFS,
    ...s,
    focus: {
      ...DEFAULT_PREFS.focus,
      ...(s.focus ?? {}),
      schedule: { ...DEFAULT_PREFS.focus.schedule, ...(s.focus?.schedule ?? {}) },
    },
  };
}

export function aiStatus(row: UserSettings) {
  return {
    chatProvider: (row.aiProvider === "anthropic" ? "anthropic" : null) ?? null,
    chatModel: row.aiModel ?? null,
    hasChatKey: !!row.aiKeyEncrypted,
    keyHint: row.aiKeyHint ?? null,
    builtInAvailable: quickmlConfigured(),
  };
}

export function serializeSettings(row: UserSettings) {
  const { activeWorkspaceId: _ws, ...prefs } = mergePrefs(row.prefs) as Prefs & { activeWorkspaceId?: unknown };
  return { ...prefs, pageCaptureAvailable: pageCaptureAvailable(), ai: aiStatus(row) };
}

/** True when the server can open a browser: a SmartBrowz endpoint, or a local Chromium. */
export function pageCaptureAvailable(): boolean {
  return !!process.env.BROWSER_WS_ENDPOINT?.trim() || !!process.env.CHROMIUM_PATH?.trim() || process.env.NODE_ENV !== "production";
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** Resolve Focus Mode into a concrete list of blocked domains for this moment. */
export function resolveBlocklist(prefs: Prefs, now = new Date()) {
  const f = prefs.focus;
  const domains = new Set<string>();
  for (const c of FOCUS_CATEGORIES) if (f.categories.includes(c.id)) c.sites.forEach((s) => domains.add(s));
  for (const s of f.customSites) {
    const d = s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
    if (d) domains.add(d);
  }
  if (!f.enabled) return { active: false, domains: [...domains], reason: "Focus Mode is off." };
  if (!f.schedule.enabled) return { active: true, domains: [...domains], reason: "Focus Mode is on." };

  let weekday = now.getUTCDay();
  let minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: prefs.timezone || "UTC",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const wd = parts.find((p) => p.type === "weekday")?.value ?? "Sun";
    weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd);
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
    const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
    minutes = h * 60 + m;
  } catch {
    /* invalid timezone: fall back to UTC */
  }
  const start = minutesOf(f.schedule.start);
  const end = minutesOf(f.schedule.end);
  const inWindow = start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
  const dayOk = f.schedule.days.includes(weekday);
  const active = inWindow && dayOk;
  return {
    active,
    domains: [...domains],
    reason: active
      ? `Scheduled focus until ${f.schedule.end}.`
      : `Outside the focus schedule (${f.schedule.start}-${f.schedule.end}).`,
  };
}

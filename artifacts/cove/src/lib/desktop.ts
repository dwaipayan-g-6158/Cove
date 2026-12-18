// Bridge between the web UI and the Cove desktop shell (Tauri v2).
// When the UI runs inside the desktop app, links are handed to a browser: from the
// floating Spotlight they open as a new tab in the browser the user was in when they
// pressed the shortcut (falling back to the default browser); from the main window
// they open in the default browser. The Spotlight window can be hidden/configured.
// In a normal browser tab every function falls back to plain web behaviour.

import { currentBrowserEnv, handOffToSafari, safariHandoffUrl, windowHooks } from "./systemBrowser";

type TauriInternals = { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };

function tauri(): TauriInternals | null {
  if (typeof window === "undefined") return null;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
  return internals ?? null;
}

/** True when running inside the Cove desktop app (Windows / macOS). */
export const isDesktop = (): boolean => tauri() !== null;

/** Open a URL. Desktop: default browser, new tab in the active window. Installed iPhone/iPad app: Safari. Web: new tab. */
export async function openExternal(url: string): Promise<void> {
  const t = tauri();
  if (t) {
    await t.invoke("open_in_browser", { url });
    return;
  }
  const toSafari = safariHandoffUrl(url, currentBrowserEnv());
  if (toSafari) {
    handOffToSafari(toSafari, () => window.open(url, "_blank", "noopener,noreferrer"), windowHooks);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/**
 * onClick for a plain <a target="_blank"> to another site. In an installed iPhone/iPad app it opens the link in
 * Safari like a tile does; everywhere else the link is left to behave as it always did.
 */
export function openLinkInSafariApp(e: { preventDefault(): void }, url: string): void {
  if (!safariHandoffUrl(url, currentBrowserEnv())) return;
  e.preventDefault();
  void openExternal(url);
}

/** Hide the floating Spotlight window (desktop only; no-op on the web). */
export async function hideSpotlight(): Promise<void> {
  const t = tauri();
  if (t) await t.invoke("hide_spotlight");
}

/** Change the global Spotlight shortcut, e.g. "CommandOrControl+Space" or "Alt+Space". */
export async function setSpotlightShortcut(shortcut: string): Promise<void> {
  const t = tauri();
  if (t) await t.invoke("set_spotlight_shortcut", { shortcut });
}

/** Current global shortcut registered by the desktop app, or null on the web. */
export async function getSpotlightShortcut(): Promise<string | null> {
  const t = tauri();
  if (!t) return null;
  return (await t.invoke("get_spotlight_shortcut")) as string;
}

/**
 * Release (true) or restore (false) the global shortcut while the user records a new
 * one, so pressing the current shortcut reaches the page instead of opening Spotlight.
 */
export async function pauseSpotlightShortcut(paused: boolean): Promise<void> {
  const t = tauri();
  if (t) await t.invoke("pause_spotlight_shortcut", { paused }).catch(() => undefined);
}

/**
 * Fit the floating Spotlight window to its content (CSS pixels, padding included).
 * Older desktop builds don't have this command: ignore the error.
 */
export async function resizeSpotlight(height: number): Promise<void> {
  await tauri()?.invoke("resize_spotlight", { height }).catch(() => undefined);
}

/** Show the main Cove window (desktop only). */
export async function showMainWindow(): Promise<void> {
  await tauri()?.invoke("show_main_window").catch(() => undefined);
}

/** Open the window that records a new global shortcut (desktop only). */
export async function openShortcutWindow(): Promise<void> {
  await tauri()?.invoke("open_shortcut_window").catch(() => undefined);
}

/** Tell the desktop shell the Spotlight page loaded, so it won't reload it on next open. */
export function reportSpotlightReady(): void {
  void tauri()?.invoke("spotlight_ready").catch(() => undefined);
}

// ---------------------------------------------------------------- tray app link
// The tray app answers on 127.0.0.1 so Cove in a normal browser tab can see whether it's
// running and connected to this Cove, and ask it to connect (the user approves in the app).
// Keep in sync with `PORTS` in desktop/src-tauri/src/bridge.rs.
const TRAY_PORTS = [47615, 47616, 47617];

export type TrayStatus = {
  app: "cove-desktop";
  version: string;
  platform: string;
  /** Connected to the Cove this page was loaded from. */
  connected: boolean;
  /** Connected to some Cove (maybe another one). */
  configured: boolean;
  /** A connect request from this Cove is waiting for approval in the app. */
  pending: boolean;
  shortcut: string;
  shortcutLabel: string;
};
export type TrayApp = { port: number; status: TrayStatus };

async function trayRequest(port: number, path: string, method: "GET" | "POST", timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(`http://127.0.0.1:${port}${path}`, { method, cache: "no-store", signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Finds the Cove tray app on this computer, or null if it isn't running (or the browser blocks it). */
export async function findTrayApp(): Promise<TrayApp | null> {
  for (const port of TRAY_PORTS) {
    try {
      const res = await trayRequest(port, "/status", "GET", 1500);
      if (!res.ok) continue;
      const status = (await res.json()) as TrayStatus;
      if (status?.app === "cove-desktop") return { port, status };
    } catch {
      // Not on this port.
    }
  }
  return null;
}

/** Asks the tray app to connect to this Cove. The user confirms in a Cove window. */
export async function connectTrayApp(port: number): Promise<TrayStatus> {
  const res = await trayRequest(port, "/connect", "POST", 5000);
  const body = (await res.json().catch(() => null)) as (TrayStatus & { error?: string }) | null;
  if (!res.ok || !body || body.error) throw new Error(body?.error ?? "The tray app didn't respond. Is it still running?");
  return body;
}

/** Disconnects the tray app from this Cove. Only works when it's connected to this Cove. */
export async function disconnectTrayApp(port: number): Promise<TrayStatus> {
  const res = await trayRequest(port, "/disconnect", "POST", 8000);
  const body = (await res.json().catch(() => null)) as (TrayStatus & { error?: string }) | null;
  if (!res.ok || !body || body.error) throw new Error(body?.error ?? "The tray app didn't respond. Is it still running?");
  return body;
}

const IS_MAC = typeof navigator !== "undefined" && /mac/i.test(navigator.platform);

/** "Control+Shift+Space" -> "Ctrl+Shift+Space" (Windows) or "⌃⇧Space" (macOS). */
export function prettyShortcut(shortcut: string): string {
  const labels: Record<string, [string, string]> = {
    control: ["Ctrl", "⌃"], ctrl: ["Ctrl", "⌃"], alt: ["Alt", "⌥"], option: ["Alt", "⌥"],
    shift: ["Shift", "⇧"], super: ["Win", "⌘"], command: ["Win", "⌘"], cmd: ["Win", "⌘"],
    commandorcontrol: ["Ctrl", "⌘"], cmdorctrl: ["Ctrl", "⌘"],
  };
  return shortcut
    .split("+")
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => labels[t.toLowerCase()]?.[IS_MAC ? 1 : 0] ?? t)
    .join(IS_MAC ? "" : "+");
}

const MODIFIER_CODE = /^(Control|Shift|Alt|Meta|OS)(Left|Right)?$/;
const NAMED_KEYS = new Set([
  "Space", "Enter", "Tab", "Backspace", "Delete", "Insert", "Home", "End", "PageUp", "PageDown",
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Backquote", "Backslash", "BracketLeft", "BracketRight",
  "Comma", "Period", "Slash", "Semicolon", "Quote", "Minus", "Equal",
  "NumpadAdd", "NumpadSubtract", "NumpadMultiply", "NumpadDivide", "NumpadDecimal", "NumpadEnter",
]);

export type RecordedShortcut =
  | { kind: "partial"; label: string }
  | { kind: "invalid"; label: string; reason: string }
  | { kind: "ok"; shortcut: string; label: string };

/** Turns a keydown into a shortcut string the desktop shell understands, e.g. "Control+Shift+K". */
export function shortcutFromEvent(e: Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">): RecordedShortcut {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push("Control");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  if (e.metaKey) mods.push("Super");
  if (MODIFIER_CODE.test(e.code)) return { kind: "partial", label: mods.length ? `${prettyShortcut(mods.join("+"))}${IS_MAC ? "" : "+"}…` : "" };

  let key: string | null = null;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  else if (/^Numpad[0-9]$/.test(e.code) || /^F([1-9]|1[0-9]|2[0-4])$/.test(e.code) || NAMED_KEYS.has(e.code)) key = e.code;
  const label = prettyShortcut([...mods, key ?? e.code].join("+"));
  if (!key) return { kind: "invalid", label, reason: "That key can't be used in a shortcut." };

  const fnKey = /^F\d+$/.test(key);
  if (!fnKey && mods.every((m) => m === "Shift")) {
    return { kind: "invalid", label, reason: `Add Ctrl, Alt${IS_MAC ? ", Option or Cmd" : ""} so it doesn't clash with typing.` };
  }
  return { kind: "ok", shortcut: [...mods, key].join("+"), label };
}

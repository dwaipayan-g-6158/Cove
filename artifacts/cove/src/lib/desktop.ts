// Bridge between the web UI and the Cove desktop shell (Tauri v2).
// When the UI runs inside the desktop app, links are handed to the user's
// default browser (Chrome/Edge/Brave/Arc/Firefox open them as a new tab in the
// most recently used window) and the Spotlight window can be hidden/configured.
// In a normal browser tab every function falls back to plain web behaviour.

type TauriInternals = { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };

function tauri(): TauriInternals | null {
  if (typeof window === "undefined") return null;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
  return internals ?? null;
}

/** True when running inside the Cove desktop app (Windows / macOS). */
export const isDesktop = (): boolean => tauri() !== null;

/** Open a URL. Desktop: default browser, new tab in the active window. Web: new tab. */
export async function openExternal(url: string): Promise<void> {
  const t = tauri();
  if (t) {
    await t.invoke("open_in_browser", { url });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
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

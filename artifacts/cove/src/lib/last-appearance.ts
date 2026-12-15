/**
 * Signed-out pages (sign-in, reset, no-access) cannot fetch the user's settings, so they would always look like a stranger's Cove.
 * AppearanceProvider saves the theme it just applied; these pages put it back before the first paint. No cache yet: follow the OS dark setting.
 */
export const LAST_APPEARANCE_KEY = "cove.lastAppearance";

export interface LastAppearance { vars: Record<string, string>; dark: boolean; themeId: string }

/** The bits of <html> we write to; narrow so tests can pass a plain object. */
export interface RootLike {
  style: { setProperty(name: string, value: string): void };
  classList: { toggle(name: string, force: boolean): unknown };
  dataset: Record<string, string | undefined>;
}

const MAX_BYTES = 20_000;

export function serializeLastAppearance(a: LastAppearance): string {
  return JSON.stringify(a);
}

/** Strict: unknown shapes, non-"--" keys and non-string values are dropped; anything unusable is null. */
export function parseLastAppearance(raw: string | null | undefined): LastAppearance | null {
  if (!raw || raw.length > MAX_BYTES) return null;
  try {
    const o = JSON.parse(raw) as Partial<LastAppearance> | null;
    if (!o || typeof o !== "object" || typeof o.dark !== "boolean" || typeof o.themeId !== "string" || !o.vars || typeof o.vars !== "object") return null;
    const vars: Record<string, string> = {};
    for (const [k, v] of Object.entries(o.vars)) if (k.startsWith("--") && typeof v === "string") vars[k] = v;
    return Object.keys(vars).length ? { vars, dark: o.dark, themeId: o.themeId } : null;
  } catch {
    return null;
  }
}

export function applyAppearanceTo(root: RootLike, a: LastAppearance): void {
  for (const [k, v] of Object.entries(a.vars)) root.style.setProperty(k, v);
  root.classList.toggle("dark", a.dark);
  root.dataset["theme"] = a.themeId;
  root.style.setProperty("color-scheme", a.dark ? "dark" : "light");
}

function safeStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}

export function saveLastAppearance(a: LastAppearance, storage: Pick<Storage, "setItem"> | null = safeStorage()): void {
  try { storage?.setItem(LAST_APPEARANCE_KEY, serializeLastAppearance(a)); } catch { /* private mode or full */ }
}

/** Puts the last signed-in look back on <html>. Without a cache, only the OS dark preference is honoured. */
export function applyLastAppearance(opts: { root?: RootLike; storage?: Pick<Storage, "getItem"> | null; prefersDark?: boolean } = {}): void {
  const root = opts.root ?? (typeof document === "undefined" ? null : document.documentElement);
  if (!root) return;
  let raw: string | null = null;
  try { raw = (opts.storage === undefined ? safeStorage() : opts.storage)?.getItem(LAST_APPEARANCE_KEY) ?? null; } catch { /* unreadable */ }
  const cached = parseLastAppearance(raw);
  if (cached) { applyAppearanceTo(root, cached); return; }
  const dark = opts.prefersDark ?? (typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches);
  root.classList.toggle("dark", dark);
  root.style.setProperty("color-scheme", dark ? "dark" : "light");
}

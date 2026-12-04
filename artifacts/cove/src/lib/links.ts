import { toast } from "sonner";
import { isDesktop, openExternal } from "@/lib/desktop";

/** Always the newest published extension build (the release workflow uploads this fixed name). */
export const EXTENSION_DOWNLOAD_URL = "https://github.com/dwaipayan-g-6158/Cove/releases/latest/download/cove-extension.zip";

/** True while the user is typing in a field, so global shortcuts and paste-to-save stay out of the way. */
export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

/** First http(s) link in pasted or dropped text, or null. */
export function extractUrl(text: string | null | undefined): string | null {
  if (!text) return null;
  const line = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith("#"));
  if (!line) return null;
  if (/^https?:\/\/\S+$/i.test(line)) return line;
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(line)) return `https://${line}`;
  return null;
}

/** Link dragged in from a browser tab, address bar or another page. */
export function urlFromDataTransfer(dt: DataTransfer | null): string | null {
  if (!dt) return null;
  return extractUrl(dt.getData("text/uri-list")) ?? extractUrl(dt.getData("text/plain"));
}

export function hasDroppableLink(dt: DataTransfer | null): boolean {
  if (!dt) return false;
  const types = Array.from(dt.types);
  return types.includes("text/uri-list") || (types.includes("text/plain") && !types.includes("Files"));
}

/** Open many links at once. Browsers only allow this after a click, and may still ask to allow pop-ups. */
export async function openAllInTabs(urls: string[]): Promise<void> {
  if (!urls.length) return;
  if (isDesktop()) {
    for (const u of urls) await openExternal(u);
    toast.success(`Opened ${urls.length} tab${urls.length === 1 ? "" : "s"} in your browser`);
    return;
  }
  let opened = 0;
  for (const u of urls) {
    // No "noopener" feature here: with it browsers always return null and we couldn't tell a blocked tab apart.
    const w = window.open(u, "_blank");
    if (!w) continue;
    w.opener = null;
    opened++;
  }
  if (opened < urls.length) {
    toast.warning(`Your browser blocked ${urls.length - opened} of ${urls.length} tabs`, {
      description: "Allow pop-ups for Cove (the icon at the end of the address bar), then choose Open all again.",
      duration: 10000,
    });
  } else {
    toast.success(`Opened ${opened} tab${opened === 1 ? "" : "s"}`);
  }
}

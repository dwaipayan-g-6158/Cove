import { Agent } from "undici";
import { isPublicHttpUrl } from "./urls";

export class NotPublicError extends Error {
  constructor(url: string) {
    super(`Address is not on the public internet (${safeHost(url)})`);
    this.name = "NotPublicError";
  }
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "invalid address";
  }
}

const MAX_REDIRECTS = 10;

// Node refuses responses with more than 16 KB of headers. Some real sites send more (gemini.google.com: about
// 30 KB). Stay on undici 7: an Agent from a newer major does not work with Node 24's built-in fetch.
const pageAgent = new Agent({ maxHeaderSize: 64 * 1024 });

/**
 * fetch() that follows redirects itself so every hop is checked with isPublicHttpUrl. A public
 * page that redirects to localhost, a home network or a cloud metadata address is refused instead
 * of being read. Returns the response and the URL it finally came from.
 */
export async function fetchPublic(
  url: string,
  init: Omit<RequestInit, "redirect"> = {},
  maxRedirects = MAX_REDIRECTS,
): Promise<{ res: Response; url: string }> {
  let current = url;
  for (let hop = 0; ; hop++) {
    if (!isPublicHttpUrl(current)) throw new NotPublicError(current);
    const res = await fetch(current, { ...init, redirect: "manual", dispatcher: pageAgent } as RequestInit);
    const location = res.headers.get("location");
    const isRedirect = res.status >= 300 && res.status < 400 && res.status !== 304 && !!location;
    if (!isRedirect) return { res, url: current };
    try {
      await res.body?.cancel();
    } catch {
      /* ignore */
    }
    if (hop >= maxRedirects) throw new Error("too many redirects");
    current = new URL(location!, current).toString();
  }
}

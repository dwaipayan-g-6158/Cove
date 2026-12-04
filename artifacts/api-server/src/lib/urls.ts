/** Turn whatever the user typed into a full http(s) URL, or null when it can't be one. */
export function normalizeInputUrl(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname.includes(".") && u.hostname !== "localhost") return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Canonical form used for duplicate detection. */
export function canonicalUrl(url: string): string {
  try {
    const u = new URL(url);
    let host = u.hostname.toLowerCase().replace(/^www\./, "");
    // URL() already drops default ports, so any port left is significant.
    if (u.port) host += `:${u.port}`;
    const params = [...u.searchParams.entries()]
      .filter(([k]) => !/^(utm_|fbclid|gclid|mc_eid|ref_src)/i.test(k))
      .sort(([a], [b]) => a.localeCompare(b));
    const qs = params.length ? `?${new URLSearchParams(params).toString()}` : "";
    const path = u.pathname.replace(/\/+$/, "");
    return `${host}${path}${qs}${u.hash && u.hash.length > 2 && u.hash.startsWith("#/") ? u.hash : ""}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * Is this an address on the public internet (best-effort SSRF guard for server-side fetches)?
 *
 * The URL parser already rewrites numeric hosts (2130706433, 0x7f.1, 017700000001) to dotted
 * IPv4, so those are caught by the range checks below. Limit: this looks at the name only. A
 * public-looking name whose DNS record points at a private address (e.g. 127.0.0.1.nip.io, or DNS
 * rebinding) is not caught; that needs a resolve-then-connect check at the socket level.
 */
export function isPublicHttpUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    // "localhost." with a trailing dot is the same host as "localhost".
    const h = u.hostname.toLowerCase().replace(/\.+$/, "");
    if (!h) return false;
    if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return false;
    if (h === "metadata.google.internal") return false;
    const ipv4 = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
    if (ipv4) {
      const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
      if (a === 10 || a === 127 || a === 0) return false;
      if (a === 169 && b === 254) return false; // link-local, incl. cloud metadata 169.254.169.254
      if (a === 172 && b >= 16 && b <= 31) return false;
      if (a === 192 && b === 168) return false;
      if (a === 100 && b >= 64 && b <= 127) return false; // carrier-grade NAT
      if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
      if (a >= 224) return false; // multicast, reserved, broadcast
    }
    if (h.startsWith("[")) return false; // any IPv6 literal (incl. ::1 and ::ffff:127.0.0.1)
    return true;
  } catch {
    return false;
  }
}

export function titleFromUrl(url: string): string {
  const d = domainOf(url);
  const base = d.split(".").slice(0, -1).join(".") || d;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

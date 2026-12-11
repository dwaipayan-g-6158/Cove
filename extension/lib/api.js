// Shared helpers for every extension page and the service worker.
// Auth uses a personal Cove token (Cove → Settings → Extension & tokens),
// sent as "Authorization: Bearer cove_…". No cookies are involved.

export class CoveError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function getConfig() {
  const { server = "", token = "", switchToOpenTab = true } = await chrome.storage.local.get([
    "server",
    "token",
    "switchToOpenTab",
  ]);
  return { server, token, switchToOpenTab };
}

export function isConfigured(cfg) {
  return Boolean(cfg.server && cfg.token);
}

/** "cove.example.com/home" → "https://cove.example.com" */
export function normalizeOrigin(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";
  // Local dev servers (localhost, 127.x, LAN IPs, *.local) speak plain HTTP, so
  // default those to http://; everything else defaults to https://.
  const host = raw.split(/[/:]/, 1)[0].toLowerCase();
  const local =
    host === "localhost" ||
    host === "0.0.0.0" ||
    raw.startsWith("[::1]") ||
    host.endsWith(".local") ||
    /^(127|10)\.\d+\.\d+\.\d+$/.test(host) ||
    /^192\.168\.\d+\.\d+$/.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host);
  const scheme = local ? "http" : "https";
  const url = new URL(raw.includes("://") ? raw : `${scheme}://${raw}`);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Use an http:// or https:// address.");
  return url.origin;
}

/** Server paths like "/api/thumbnails/x.jpg" → absolute URL on the Cove server. */
export function absolute(server, path) {
  if (!path) return "";
  return path.startsWith("/") ? server + path : path;
}

export async function request(cfg, path, init = {}) {
  if (!isConfigured(cfg)) throw new CoveError("not_configured", "Connect Cove in the extension options first.");
  let res;
  try {
    res = await fetch(`${cfg.server}/api${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${cfg.token}`,
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(init.headers || {}),
      },
    });
  } catch {
    throw new CoveError("offline", `Can't reach your Cove at ${cfg.server} right now.`);
  }
  if (!res.ok) {
    let message = "";
    try {
      message = (await res.json()).error || "";
    } catch {
      // Not JSON; fall through to the generic message.
    }
    const code = res.status === 401 ? "unauthorized" : res.status === 403 ? "inactive" : "http";
    throw new CoveError(code, message || `Cove answered with ${res.status}.`, res.status);
  }
  if (res.status === 204) return null;
  return res.json();
}

export async function api(path, init) {
  return request(await getConfig(), path, init);
}

export function isSavable(url) {
  return /^https?:\/\//i.test(url || "");
}

export function saveUrl(url, title, groupId) {
  const body = { url };
  if (title && title.trim()) body.title = title.trim();
  if (groupId) body.groupId = String(groupId);
  return api("/dials", { method: "POST", body: JSON.stringify(body) });
}

/**
 * Looks for a URL among the links cached on this device (every group's tiles, the Inbox list
 * and the library summary). Returns the saved dial or null. No network call.
 */
export async function findSavedByUrl(url) {
  if (!isSavable(url)) return null;
  const key = sameUrlKey(url);
  const all = await chrome.storage.local.get(null);
  for (const [k, v] of Object.entries(all)) {
    let list = null;
    if (k.startsWith("dials:") && Array.isArray(v)) list = v;
    else if (k === "w:inbox") list = v?.data?.items;
    else if (k === "w:summary") list = [...(v?.data?.recentlyAdded || []), ...(v?.data?.mostVisited || [])];
    const hit = list?.find((d) => d?.url && sameUrlKey(d.url) === key);
    if (hit) return hit;
  }
  return null;
}

/** Comparable form of a URL for "is this already open?" checks. */
export function sameUrlKey(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "");
    return `${host}${path}${u.search}`;
  } catch {
    return url;
  }
}

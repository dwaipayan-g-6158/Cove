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
  const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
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
    throw new CoveError("offline", "Can't reach your Cove right now.");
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
  if (groupId) body.groupId = Number(groupId);
  return api("/dials", { method: "POST", body: JSON.stringify(body) });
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

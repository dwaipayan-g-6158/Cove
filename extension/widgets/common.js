// Shared helpers for new-tab widgets. Every widget module exports `mount(ctx)` and returns a card element
// right away; data arrives from the device cache first and is refreshed in the background.

import { request } from "../lib/api.js";
import { icon } from "../lib/links.js";

export const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const c of children) if (c != null && c !== false) node.append(c);
  return node;
};

/** A widget card: header (icon + label + optional link/control) and a body to fill. */
export function card({ id, label, iconName, link, linkLabel, wide = false }) {
  const body = el("div", { className: "w-body" });
  const head = el("div", { className: "w-head" });
  const eyebrow = el("div", { className: "eyebrow" }, icon(iconName), el("span", { textContent: label }));
  head.append(eyebrow);
  if (link) head.append(el("a", { className: "w-link", href: link, textContent: linkLabel || "Open" }));
  const root = el("section", { className: `widget${wide ? " wide" : ""}`, id: `w-${id}` }, head, body);
  root.setAttribute("aria-label", label);
  return { root, head, body };
}

const inflight = new Map();

/**
 * Stale-while-revalidate for a Cove API path. Calls `onData` with the cached copy (if any) and again
 * with fresh data when the cached copy is older than `ttl`. Requests for the same key are shared.
 */
export async function swr(ctx, key, path, ttl, onData) {
  const store = (await chrome.storage.local.get(key))[key];
  if (store?.data) onData(store.data, true);
  if (store?.at && Date.now() - store.at < ttl) return;
  if (!inflight.has(key)) {
    inflight.set(
      key,
      request(ctx.cfg, path)
        .then((data) => {
          chrome.storage.local.set({ [key]: { at: Date.now(), data } });
          return data;
        })
        .finally(() => setTimeout(() => inflight.delete(key), 1000)),
    );
  }
  try {
    onData(await inflight.get(key), false);
  } catch (err) {
    if (!store?.data) onData(null, false, err);
  }
}

export const MIN = 60_000;
export const HOUR = 60 * MIN;

export function favicon(ctx, dial) {
  const src = ctx.absolute(dial.faviconUrl);
  if (!src) return el("span", { className: "fav-ph" });
  const img = el("img", { src, alt: "", loading: "lazy" });
  img.addEventListener("error", () => img.replaceWith(el("span", { className: "fav-ph" })));
  return img;
}

/** A compact link row that opens through the same path as a tile (counts the visit, honours tab switching). */
export function dialRow(ctx, dial) {
  const a = el(
    "a",
    { href: dial.url, title: `${dial.title}\n${dial.url}` },
    favicon(ctx, dial),
    el("span", { className: "t", textContent: dial.title }),
    el("span", { className: "d", textContent: dial.domain || "" }),
  );
  a.addEventListener("click", (e) => {
    e.preventDefault();
    ctx.openDial(dial, e);
  });
  a.addEventListener("auxclick", (e) => {
    if (e.button !== 1) return;
    e.preventDefault();
    ctx.openDial(dial, e);
  });
  return el("li", {}, a);
}

export function ago(iso) {
  const d = Date.now() - new Date(iso).getTime();
  const days = Math.floor(d / 86_400_000);
  if (days < 1) return "today";
  if (days < 2) return "yesterday";
  if (days < 30) return `${days} days ago`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months} month${months === 1 ? "" : "s"} ago`;
  const years = Math.round(days / 365);
  return `${years} year${years === 1 ? "" : "s"} ago`;
}

/* Cove service worker: offline app shell.
 * - /api/* and cross-origin requests are never touched (always live, never cached: private data).
 * - Hashed build assets (/assets/*) are cache-first (immutable).
 * - Everything else same-origin is network-first, falling back to cache; navigations fall back
 *   to the cached app shell so the SPA boots offline.
 */
const VERSION = "cove-v3";
const SHELL = ["/", "/manifest.webmanifest", "/favicon.svg", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  // No skipWaiting here: a first install activates on its own, while an update waits until the
  // page asks (via the "New version available" toast) so a tab never swaps shells mid-session.
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)));
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function put(req, res) {
  if (res && res.ok && res.type === "basic") {
    const c = await caches.open(VERSION);
    await c.put(req, res.clone());
  }
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  // Catalyst sign-in/sign-out markers must reach the gateway (catalyst-native-auth).
  if (url.pathname.startsWith("/__catalyst/") || url.pathname.startsWith("/accounts/")) return;
  // Vite dev internals (HMR client / websocket pings) must stay live.
  if (url.pathname.startsWith("/@vite/") || url.searchParams.has("t") && url.pathname.startsWith("/src/")) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => put("/", res))
        .catch(async () => (await caches.match("/")) || Response.error()),
    );
    return;
  }

  if (url.pathname.startsWith("/assets/")) {
    // Hashed files never change, so ignore Vary: the host answers with "Vary: Origin", and the page's own script request carries an Origin header
    // that a plain fetch() (the idle prefetch) does not, so without this the stored copy is not found offline and the page stays blank.
    event.respondWith(caches.match(req, { ignoreVary: true }).then((hit) => hit || fetch(req).then((res) => put(req, res))));
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => put(req, res))
      .catch(async () => (await caches.match(req)) || Response.error()),
  );
});

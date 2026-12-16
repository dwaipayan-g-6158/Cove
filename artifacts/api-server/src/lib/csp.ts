/**
 * The Content-Security-Policy Cove sends, as Report-Only for now (see app.ts). What each source is for:
 *  - style 'unsafe-inline': Tailwind, Radix and framer-motion set style attributes at run time.
 *  - fonts.googleapis.com / fonts.gstatic.com: the Inter stylesheet and its files (index.html).
 *  - www.google.com and *.gstatic.com: Google's favicon service answers on the first and redirects to the second.
 *  - Iconify's API hosts: icons are fetched by name the first time they are drawn.
 *  - 127.0.0.1:47615-47617: the web app asks the Cove desktop tray app whether it is running (artifacts/cove/src/lib/desktop.ts TRAY_PORTS).
 *  - static.zohocdn.com: the Catalyst Web SDK, which draws the sign-in form in a same-origin frame (frame-src 'self').
 * Thumbnails and Stratus/SmartBrowz pictures are served by our own /api/thumbnails, so 'self' covers them.
 * Enforcing this, and flipping the test.fail in e2e/catalyst-access-sweep.spec.ts, waits until Development shows no violations.
 */
export const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' https://static.zohocdn.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://www.google.com https://*.gstatic.com",
  "connect-src 'self' https://api.iconify.design https://api.simplesvg.com https://api.unisvg.com http://127.0.0.1:47615 http://127.0.0.1:47616 http://127.0.0.1:47617",
  "frame-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

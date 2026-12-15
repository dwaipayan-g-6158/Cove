/**
 * The Catalyst Web SDK, for Native Authentication's EMBEDDED sign-in form (Zoho's form in an iframe in your page).
 * Origin: reference app, <web>/src/lib/auth/catalyst-client.ts. Guides: ../references/setup.md, sign-in.md, sign-out.md.
 *
 * CHANGE WHEN COPYING: CDN_URL's version (must match what Console > Authentication > Authentication Type shows for
 * "Embedded"; confirm it there), the two stylesheet names, and where signOut lands. Keep everything else.
 *
 * The SDK is loaded at runtime, not from index.html: /__catalyst/sdk/init.js is served by the Catalyst gateway
 * (your server never defines that route) and resolves the project, ZAID and org for whichever host served the
 * page, so one build works in Development and Production. A local build that never reaches a Catalyst host fails
 * to load it and says so. [MEASURED 2026-11-11]
 *
 * ALSO NEEDED, outside this file:
 *  - The element passed to renderSignInForm needs an EXPLICIT height; with none the frame is 150 px. The SDK
 *    never resizes it, so the host page must grow it from iframe.contentDocument (same-origin on the AppSail host,
 *    which is why that read is allowed). (150 px: [MEASURED 2026-11-13]; never resizes: [MEASURED shipped])
 *  - Console > Authentication > Whitelisting > Authorized Domains: add your host with CORS and iFrame enabled (the form is an iframe).
 *    Whether the entry grants "trust" is CONTESTED, both readings measured: (a) first project: with the entry the bare
 *    GET /accounts/p/<zaid>/signin still answered 400 "Untrusted Domain" [MEASURED 2026-11-11]; (b) probe project: the same bare page
 *    answered 200 with the entry present and no accepted AppSail-host invite, cause not isolated [MEASURED 2026-11-13]. Probe: on a fresh
 *    service, GET that page (with a cookie jar) before and after adding the entry. In both, the SDK-rendered form worked. Keep adding the entry.
 *  - Bounce routes for the markers the SDK pushes: catalyst-bounce.ts / catalyst-bounce-component.tsx.
 */

import { AUTH_CSS_VERSION } from './recovery-url'; // one version for the frame's sheets and the /recover URL

declare global {
  interface Window {
    // The Web SDK ships no types.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    catalyst?: any;
  }
}

const CDN_URL = 'https://static.zohocdn.com/catalyst/sdk/js/4.6.2/catalystWebSDK.js'; // [MEASURED 2026-11-11] 4.6.2 is what the Console generated
const INIT_URL = '/__catalyst/sdk/init.js';
const SDK_READY_TIMEOUT_MS = 3000;

/**
 * The CDN script alone leaves window.catalyst.auth present but INERT: a truthiness check passes and signIn() then
 * renders nothing into a silently blank card. Readiness is this condition, in one place, so the wait loop and the
 * guard cannot disagree. [MEASURED shipped]
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const isCatalystSdkReady = (sdk: any): boolean =>
  typeof sdk?.auth?.signIn === 'function' && typeof sdk?.auth?.signOut === 'function';

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
    const script = document.createElement('script');
    script.src = src;
    script.async = false; // dynamically inserted scripts otherwise run out of order
    script.onload = () => resolve();
    script.onerror = () => {
      // Drop the failed tag: the early return above treats a present tag as loaded, so a 404'd tag left behind
      // makes the retry resolve instantly against a script that never ran.
      script.remove();
      reject(new Error(`Could not load ${src}`));
    };
    document.head.appendChild(script);
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let loadPromise: Promise<any> | null = null;

/** Loads the Web SDK and waits until it is genuinely usable, not merely present. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function loadCatalystSDK(): Promise<any> {
  if (loadPromise) return loadPromise;
  const attempt = (async () => {
    await loadScript(CDN_URL);
    await loadScript(INIT_URL);
    const start = Date.now();
    while (!isCatalystSdkReady(window.catalyst) && Date.now() - start < SDK_READY_TIMEOUT_MS) {
      await new Promise((r) => setTimeout(r, 50));
    }
    if (!isCatalystSdkReady(window.catalyst)) throw new Error('The Zoho sign-in form could not start.');
    return window.catalyst;
  })();
  // Do not memoise a rejection: the page offers a retry, and re-awaiting a rejected promise fails instantly for ever.
  loadPromise = attempt.catch((err: unknown) => { loadPromise = null; throw err; });
  return loadPromise;
}

/**
 * Renders the embedded email/password form into an element.
 *
 * NO service_url, after three failures seen in production by a sibling app and recorded by the reference app [MEASURED shipped]:
 *  1. service_url on your OWN origin: the frame shows "refused to connect", because your root document sends X-Frame-Options.
 *  2. service_url together with catalyst_auth true: the frame loads your "/", which redirects to this very page, which
 *     mounts this component again INSIDE the frame (recursive nested iframes; the inner frame never gets input).
 *  3. service_url omitted (the settled shape): the SDK's "already signed in" fast path only marks its transition with
 *     history.pushState('/__catalyst/<project>/auth/signin-redirect') and stops. catalyst-bounce-component.tsx turns
 *     that into a real navigation.
 *
 * css_url must be ABSOLUTE (the frame resolves it against its own origin) and it REPLACES Zoho's embedded_signin.css
 * rather than extending it: your sheet must @import Zoho's own embedded_signin.css first, or the form loses its step
 * toggles. [MEASURED shipped]
 * forgot_password_css_url styles Zoho's recovery page ("Forgot Password?") shown in the same frame; without it Zoho's
 * own styling is used. That sheet must likewise @import Zoho's embedded_password_reset.css first, or every recovery
 * step is drawn at once. [MEASURED 2026-11-20]
 */

export async function renderSignInForm(elementId: string): Promise<void> {
  const sdk = await loadCatalystSDK();
  await sdk.auth.signIn(elementId, {
    // Versioned so a stale cached sheet (max-age 3600) can never strip the step toggles.
    css_url: `${window.location.origin}/catalyst-auth.css?v=${AUTH_CSS_VERSION}`,
    forgot_password_css_url: `${window.location.origin}/catalyst-recovery.css?v=${AUTH_CSS_VERSION}`,
  });
}

/**
 * Ends the Catalyst (Zoho) session itself. Signing out of your own session alone leaves the person able to re-enter:
 * your sign-in page's poll would mint a new session from the live Zoho one. The SDK does NOT navigate here: it
 * pushState-marks /accounts/p/<zaid>/logout?serviceurl=... and stops, so the real logout request happens only when
 * the bounce component reloads that exact URL. [MEASURED shipped] Call order in the reference app's logout mutation:
 *   onMutate (the click, Zoho-backed sessions only, never the Admin seat or an offline fake): markSigningOut(); clearBounceGuard('signout');
 *   POST your own logout route;
 *   onSuccess, AFTER your session cache is swapped to signed-out: void catalystSignOut().
 * Where the other pieces go: catalyst-bounce.ts, bottom. See ../references/sign-out.md.
 * The argument is the page Zoho lands on afterwards (it ends up as the logout URL's serviceurl).
 */
export async function catalystSignOut(): Promise<void> {
  try {
    const sdk = await loadCatalystSDK();
    await sdk.auth.signOut(`${window.location.origin}/sign-in`);
  } catch {
    window.location.href = `${window.location.origin}/sign-in`;
  }
}

/**
 * The pure rules behind the bounce (catalyst-bounce-component.tsx), kept free of any router so they test without one.
 * Origin: reference app, <web>/src/lib/auth/catalyst-bounce.ts. Guides: ../references/sign-in.md, sign-out.md.
 *
 * CHANGE WHEN COPYING: nothing required; the storage keys use the "app." prefix, rename it to your app's.
 *
 * THE FACT THIS RESTS ON: both sdk.auth.signIn() (when the visitor already has a valid Zoho identity) and EVERY
 * sdk.auth.signOut() do NOT navigate. They mark the transition with history.pushState to an internal URL and stop:
 *   sign-in marker  /__catalyst/<project>/auth/signin-redirect
 *   sign-out marker /accounts/p/<zaid>/logout?serviceurl=...
 * Your server never sees a request for either, so the state change only happens once something makes a real network
 * request to THAT EXACT URL. Reloading "/" instead looks right for sign-in (the frame's own requests already set the
 * session) and SILENTLY BREAKS sign-out: the logout URL is never requested, so the Zoho session stays alive under a
 * page that looks signed out. [MEASURED shipped] (first found in a sibling production app, then met again by the
 * reference app's hot loop, 2026-11-11)
 *
 * Also required, outside this file: your service worker must not answer navigations under /__catalyst/ or /accounts/
 * (return before its navigation fallback), or the reload is served the cached shell instead of reaching the gateway.
 * Bump the worker's cache version when you add that. [MEASURED shipped]
 */

/** The two markers, each needing its own one-shot guard so one cannot swallow the other's bounce. */
export type BounceKind = 'signin' | 'signout';

const PREFIXES: Record<BounceKind, string> = {
  signin: '/__catalyst/',
  signout: '/accounts/',
};

export const guardKey = (kind: BounceKind) => `cove.catalystBounce.${kind}`;

/** Which marker this path is, or null when it is an ordinary route. */
export function bounceKindFor(path: string): BounceKind | null {
  for (const [kind, prefix] of Object.entries(PREFIXES) as [BounceKind, string][]) {
    if (path.startsWith(prefix)) return kind;
  }
  return null;
}

/**
 * Whether to force a hard reload of the current URL: one shot per kind per tab.
 * The guard exists only to break the SIGN-IN loop (each pass re-enters through the same marker). A sign-out is always
 * a deliberate click and cannot loop, so EVERY sign-out must hand it a fresh shot (clearBounceGuard below) and a
 * completed sign-in clears the sign-in one. sessionStorage survives the bounce's own reload, so without this the
 * second sign-out of a tab (out, in, out) skips the reload that performs the logout. [INFERRED] (found in code review 2026-11-11; the fix shipped)
 */
export function shouldBounce(kind: BounceKind, alreadyAttempted: boolean): boolean {
  // kind is not consulted today; it is kept so a caller cannot ask about one kind and be answered about another.
  void kind;
  return !alreadyAttempted;
}

// ---------------------------------------------------------------------------------------------
// Signing out

/** Set for as long as a sign-out is in flight, so the sign-in page does not undo it. */
const SIGNING_OUT_KEY = 'cove.catalystSigningOut';

/**
 * Whether the sign-in page may poll your session-minting route (the "bridge", e.g. POST /auth/catalyst-session).
 *
 * Signing out swaps your cache to signed-out BEFORE catalystSignOut() has finished loading the Web SDK, so the sign-in
 * page mounts while the Zoho session is still alive. Its first poll would mint a fresh session and navigate to the
 * dashboard; the logout that follows ends only the Zoho session, leaving the person signed in after asking to leave.
 * [INFERRED] (found in code review 2026-11-11; the fix shipped). What WAS measured the same day: POSTing your own logout route alone
 * leaves the Zoho session alive, and the sign-in page's poll then mints a new session at once. [MEASURED 2026-11-11]
 *
 * The flag is compared with the document's own start time (performance.timeOrigin), not cleared on mount: a mount
 * DURING the signing-out document must not poll; the fresh document the logout's serviceurl lands on must. Only the
 * timestamps tell those two apart.
 */
export function mayPollForSession(signingOutAt: number | null, documentStartedAt: number): boolean {
  return signingOutAt === null || signingOutAt < documentStartedAt;
}

/** Call on the sign-out click, before your own session is swapped to signed-out. */
export function markSigningOut(): void {
  try { sessionStorage.setItem(SIGNING_OUT_KEY, String(Date.now())); } catch { /* private mode */ }
}

export function signingOutAt(): number | null {
  try {
    const raw = sessionStorage.getItem(SIGNING_OUT_KEY);
    if (raw === null) return null;
    const at = Number(raw);
    return Number.isFinite(at) ? at : null;
  } catch { return null; }
}

export function clearSigningOut(): void {
  try { sessionStorage.removeItem(SIGNING_OUT_KEY); } catch { /* private mode */ }
}

/** Hands a kind a fresh one-shot. Every sign-out calls this; a sign-in never does (it would re-arm the loop). */
export function clearBounceGuard(kind: BounceKind): void {
  try { sessionStorage.removeItem(guardKey(kind)); } catch { /* private mode */ }
}

// WHERE EACH PIECE IS CALLED in the reference app:
//  - logout mutation onMutate (the click): markSigningOut(); clearBounceGuard('signout');   then onSuccess, after the cache swap: catalystSignOut()
//  - sign-in page's poll effect, and the landing mint that runs before the app draws:
//      const at = signingOutAt(); if (!mayPollForSession(at, performance.timeOrigin)) return; if (at !== null) clearSigningOut();
//  - sign-in page, when the session exchange succeeds: clearBounceGuard('signin');
//  - the bounce component (catalyst-bounce-component.tsx): shouldBounce / guardKey; its "Try again" button calls clearBounceGuard(kind).


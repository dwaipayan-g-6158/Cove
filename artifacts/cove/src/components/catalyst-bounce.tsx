import { useEffect, useState } from 'react';
import { bounceKindFor, clearBounceGuard, guardKey, shouldBounce, type BounceKind } from '@/lib/catalyst-bounce';

/**
 * Finishes what the Catalyst Web SDK only MARKED. Origin: reference app, <web>/src/components/catalyst-auth-bounce.tsx.
 * Guides: ../references/sign-in.md, sign-out.md. Pure rules: ./catalyst-bounce.ts.
 *
 * CHANGE WHEN COPYING: the styling and wording, and the optional beforeReload hook (marked CHANGE).
 * Then REGISTER the routes, ahead of your SPA catch-all, for BOTH prefixes. wouter, as shipped:
 *   <Route path="/__catalyst/*?">{(p) => <CatalystBounceRoute path={`/__catalyst/${p['*'] ?? ''}`} />}</Route>
 *   <Route path="/accounts/*?">{(p) => <CatalystBounceRoute path={`/accounts/${p['*'] ?? ''}`} />}</Route>
 * With another router, match any path starting with those prefixes and pass the full path through.
 *
 * Why it exists: signIn()'s "already signed in" path and every signOut() pushState an internal URL and stop. wouter
 * patches history.pushState globally, so it treats that marker as a route change, unmounts the page (including the
 * sign-in page's own poll) and falls through to your 404. This forces a real document load of THAT EXACT URL, which is
 * itself the request that completes the sign-in or the sign-out; each marker URL carries its own landing spot
 * (login_redirect in app-config.json, serviceurl on the logout URL), so the platform decides where the browser goes next. [MEASURED shipped]
 */
export function CatalystAuthBounce({ kind, beforeReload }: { kind: BounceKind; beforeReload?: () => void }) {
  const [spent, setSpent] = useState(false);

  useEffect(() => {
    const key = guardKey(kind);
    let attempted = false;
    // sessionStorage throws in a private window with site data blocked; a bounce that cannot be guarded is still
    // better than no bounce, so an unreadable guard means "not yet attempted".
    try { attempted = sessionStorage.getItem(key) === '1'; } catch { /* unreadable */ }
    if (!shouldBounce(kind, attempted)) { setSpent(true); return; }
    try { sessionStorage.setItem(key, '1'); } catch { /* unwritable */ }
    beforeReload?.(); // CHANGE: the reference app arms a full-screen cover here so the reload does not flash; optional.
    window.location.reload();
    // beforeReload is deliberately not a dependency: a new function identity must not re-run the effect, which would find its own guard spent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  // The one-shot is spent. Do NOT redirect to /sign-in automatically: the sign-in page calls signIn(), whose "already
  // signed in" path pushes this very marker again, which lands here, finds the guard spent, redirects... a hot loop of
  // about 2.5 turns a second, each firing your session-bridge POST and session GET, that showed on screen only as an
  // empty card. [MEASURED 2026-11-11] The spent path must be TERMINAL: say so, and let the person ask for another
  // attempt. Retrying hands the guard back and does a real document load, so the next pass is a genuine first attempt.
  if (spent) {
    return (
      <div style={{ display: 'grid', minHeight: '100dvh', placeItems: 'center', background: '#0b0c17', color: '#fff', padding: '0 1.5rem' }}>
        <div style={{ maxWidth: '24rem', textAlign: 'center' }}>
          <p style={{ fontSize: '1.125rem' }}>We could not finish signing you in.</p>
          <p style={{ marginTop: '0.5rem', fontSize: '0.875rem', color: '#b9bcd6' }}>
            Your Zoho account was verified, but the app did not receive it. Trying again usually clears it; if it does not, ask your admin.
          </p>
          <button
            type="button"
            style={{ marginTop: '1.5rem', borderRadius: '0.5rem', padding: '0.5rem 1rem', background: 'rgba(255,255,255,0.1)', color: '#fff', border: 0 }}
            onClick={() => { clearBounceGuard(kind); window.location.assign('/sign-in'); }}
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', minHeight: '100dvh', placeItems: 'center', background: '#0b0c17', color: '#b9bcd6' }}>
      <p style={{ fontSize: '0.875rem' }}>Finishing up...</p>
    </div>
  );
}

/** The route element for one marker prefix, resolved from the current path. */
export function CatalystBounceRoute({ path }: { path: string }) {
  const kind = bounceKindFor(path);
  return kind ? <CatalystAuthBounce kind={kind} /> : null;
}


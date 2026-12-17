/** Pure helpers for the /recover page (catalyst-native-auth/password-reset.md sections 3–4). */

/** The address hint from `#login=` (preferred) or `?login=`, strictly checked. A raw "+" stays "+". */
export function loginFromLocation(hash: string, search: string): string {
  const pick = (s: string) => {
    const m = /(?:^|[#?&])login=([^&]*)/.exec(s);
    if (!m) return "";
    try { return decodeURIComponent(m[1]!.replace(/\+/g, "%2B")); } catch { return ""; }
  };
  const raw = (pick(hash) || pick(search)).trim();
  if (raw.length > 254 || !/^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(raw)) return "";
  return raw.toLowerCase();
}

/** Bump with the ?v= in public/catalyst-auth.css and catalyst-recovery.css: a stale cached sheet must never strip Zoho's step toggles. */
export const AUTH_CSS_VERSION = 14;

/**
 * Cove's own reset page for this address (same-origin, themed, prefilled). The address rides in the fragment, which never reaches a server log.
 * The sign-in card uses it for Zoho's "Set password now" link, whose own target is a bare, unstyled page.
 */
export function recoverPath(login: string): string {
  const v = loginFromLocation(`#login=${encodeURIComponent((login ?? "").trim())}`, "");
  return v ? `/recover#login=${encodeURIComponent(v)}` : "/recover";
}

/** This environment's ZAID from the gateway's /__catalyst/sdk/init.js, or "". */
export function zaidFromInit(script: string): string {
  return /\bzaid\s*:\s*"(\d{6,})"/.exec(script)?.[1] ?? "";
}

/** Zoho's recovery page, same-origin, styled by Cove's recovery sheet; finishes on /sign-in. */
export function recoveryUrl(origin: string, zaid: string, login: string): string {
  const back = encodeURIComponent(`${origin}/sign-in`);
  const css = encodeURIComponent(`${origin}/catalyst-recovery.css?v=${AUTH_CSS_VERSION}`);
  return `${origin}/accounts/p/${zaid}/password?css_url=${css}&portal=${zaid}&servicename=ZohoCatalyst&serviceurl=${back}&hide_signup=true&dcc=true&LOGIN_ID=${encodeURIComponent(login)}`;
}

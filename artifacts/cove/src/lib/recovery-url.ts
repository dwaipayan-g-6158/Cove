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

/** This environment's ZAID from the gateway's /__catalyst/sdk/init.js, or "". */
export function zaidFromInit(script: string): string {
  return /\bzaid\s*:\s*"(\d{6,})"/.exec(script)?.[1] ?? "";
}

/** Zoho's recovery page, same-origin, styled by Cove's recovery sheet; finishes on /sign-in. */
export function recoveryUrl(origin: string, zaid: string, login: string): string {
  const back = encodeURIComponent(`${origin}/sign-in`);
  const css = encodeURIComponent(`${origin}/catalyst-recovery.css?v=7`);
  return `${origin}/accounts/p/${zaid}/password?css_url=${css}&portal=${zaid}&servicename=ZohoCatalyst&serviceurl=${back}&hide_signup=true&dcc=true&LOGIN_ID=${encodeURIComponent(login)}`;
}

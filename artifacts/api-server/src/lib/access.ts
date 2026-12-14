/**
 * Who may use Cove. Pure rules, no I/O, so they can be unit tested.
 * Cove is free to join for Zoho company addresses.
 */

export const ALLOWED_EMAIL_DOMAINS = ["zohocorp.com"] as const;

/** Individual addresses allowed outside the domain list (dev/prod test account). */
export const ALLOWED_EMAIL_EXCEPTIONS = ["dwaipayan.g@zohotest.com"] as const;

export const DOMAIN_REFUSAL = `Cove only accepts ${ALLOWED_EMAIL_DOMAINS.map((d) => `@${d}`).join(" and ")} email addresses.`;

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/** Trimmed, lowercased address, or null if it isn't a plain ASCII email. */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const e = raw.trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

/** True only for an exact allowed domain (no subdomains, no look-alikes). */
export function isAllowedEmail(raw: unknown): boolean {
  const e = normalizeEmail(raw);
  if (!e) return false;
  if ((ALLOWED_EMAIL_EXCEPTIONS as readonly string[]).includes(e)) return true;
  const domain = e.slice(e.lastIndexOf("@") + 1);
  return (ALLOWED_EMAIL_DOMAINS as readonly string[]).includes(domain);
}

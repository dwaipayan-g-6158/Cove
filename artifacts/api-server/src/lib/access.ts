/**
 * Who may use Cove. Pure rules, no I/O, so they can be unit tested.
 * Cove is free to join for Zoho company addresses; invites are optional.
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

type InviteLike = { email: string | null; usedAt: Date | null; revokedAt: Date | null; expiresAt: Date | null; createdAt?: Date | null };

/** The pending invite addressed to this email (oldest first), or null. */
export function pickActivationInvite<T extends InviteLike>(rows: T[], email: string, now = Date.now()): T | null {
  const target = normalizeEmail(email);
  if (!target) return null;
  const pending = rows.filter(
    (i) => normalizeEmail(i.email) === target && !i.usedAt && !i.revokedAt && !(i.expiresAt && i.expiresAt.getTime() < now),
  );
  pending.sort((a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0));
  return pending[0] ?? null;
}

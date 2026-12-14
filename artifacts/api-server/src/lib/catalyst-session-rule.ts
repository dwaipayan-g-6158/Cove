/**
 * Who may trade a Catalyst identity for YOUR session, as one pure rule (the route does the lookups; this decides).
 * Origin: reference app, <api>/src/lib/catalyst-session.ts. Guides: ../references/server-identity.md, users.md.
 *
 * CHANGE WHEN COPYING: isAdminRole (your never-via-Zoho role, if you have one), the membership shape, and NO_ACCESS wording.
 * Env: APP_USER_ROLE_ID = this project's App User role id (Console > Authentication > Roles). It is per project; there
 * is no portable default, so leave it unset only on a stack where you accept the role-name check alone.
 *
 * Every refusal reads the SAME (NO_ACCESS) for: no account, wrong role, an Admin account, an unreadable role. The wording
 * must not let a stranger learn which accounts exist.
 */

/** Your app's own reserved role that must never sign in through Zoho (the reference app's break-glass Admin). Delete if you have none. */
const isAdminRole = (role?: string): boolean => role === "Admin";

/**
 * Whether a Catalyst PROJECT role is an administrator one. Matched loosely on purpose: the label is Zoho's to choose
 * ("App Administrator" today) and a rename must fail closed. Used when INVITING or ADOPTING a user (users-seam.ts);
 * sign-in uses the stricter allowlist below. [MEASURED shipped]
 */
export const isPlatformAdmin = (roleName?: string): boolean => /admin/i.test(roleName ?? "");

/** The one role a member's Zoho user may carry: Catalyst's own App User, compared trimmed and case-insensitively. */
export const APP_USER_ROLE_NAME = "app user";

/**
 * An ALLOWLIST, not a denylist: the role name must be exactly "App User" (trimmed, any case), and when the project's App
 * User role id is configured the identity must carry that same id (fail closed: a record with no id is refused then).
 * A real App User reads role_details.role_name === "App User" with the project's own role_id. [MEASURED 2026-11-13]
 * The role id stops a user renamed or duplicated into a role merely NAMED "App User". [INFERRED]
 */
export function isAppUserIdentity(identity: { roleName?: string | undefined; roleId?: string | undefined }, expectedRoleId?: string): boolean {
  if ((identity.roleName ?? "").trim().toLowerCase() !== APP_USER_ROLE_NAME) return false;
  const expected = (expectedRoleId ?? "").trim();
  return expected === "" || (identity.roleId ?? "").trim() === expected;
}

export const NO_ACCESS = "This Zoho account cannot open the app. Ask your admin to add you.";

export type SessionRefusal = { status: number; message: string };

export type CatalystSessionInput = {
  /** Whether the Zoho door is available on this server at all (APP_SIGN_IN_MODE is "catalyst" or "zoho-only"). */
  enabled: boolean;
  /** The Zoho user on the request (catalystIdentity()), or null when it carries no valid session. */
  identity: { email: string; roleName?: string | undefined; roleId?: string | undefined } | null;
  /** YOUR account whose EMAIL equals the lower-cased Zoho email. Match on email, never on a username. */
  account: { id: string } | null;
  /** That account's membership row, if any. */
  membership: { role?: string | undefined; approved?: string | undefined } | null;
};

/** The refusal this attempt earns, or null when it may proceed. Pass "" for appUserRoleId to mean "not configured" in tests. */
export function catalystSessionRefusal(input: CatalystSessionInput, appUserRoleId: string | undefined = process.env["APP_USER_ROLE_ID"]): SessionRefusal | null {
  // A server without the Zoho door answers a plain 404: it does not advertise that a Catalyst sign-in exists.
  if (!input.enabled) return { status: 404, message: "Not found." };
  // A poll with no Zoho session is a 401 and must NOT count toward a failed-attempt throttle (the sign-in page polls).
  if (!input.identity) return { status: 401, message: "Sign in with your Zoho account to continue." };
  // Only an App User may trade a Zoho identity for a session. The project owner, a developer or a "Super User" are Catalyst
  // users too and their role names need not contain "admin", so a denylist (/admin/i, then "empty") would let one in the
  // moment its address matched a member's, and the project owner's address is exactly such a candidate. It is also
  // defence in depth: the gateway presents an ANONYMOUS request as user type "admin" (the project owner) even with catalyst_auth
  // true [MEASURED 2026-11-13]; the identity read answers 401 for it, and this keeps the owner out even if that ever changes.
  // A role that cannot be read (empty, blank, missing) cannot be ruled out: refuse. The allowlist (over a denylist) is a design
  // choice [INFERRED]; a real App User's exact role name was read on the probe project [MEASURED 2026-11-13].
  if (!isAppUserIdentity(input.identity, appUserRoleId)) return { status: 403, message: NO_ACCESS };
  // A valid Zoho identity on its own earns nothing: a Cove account must exist.
  if (!input.account) return { status: 403, message: NO_ACCESS };
  // Your reserved role must be unreachable through Zoho. Worded exactly like a missing account so it cannot confirm it exists.
  if (isAdminRole(input.membership?.role)) return { status: 403, message: NO_ACCESS };
  if (input.membership?.approved === "deactivated")
    return { status: 403, message: "This account has been deactivated. Contact your admin." };
  // No membership row, or one still awaiting approval, passes to the session exactly as a password sign-in does: your
  // request-context check refuses it afterwards ("awaiting approval"); judging it here too would be a second place to disagree.
  return null;
}

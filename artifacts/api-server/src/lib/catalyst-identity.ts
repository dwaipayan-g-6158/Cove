/**
 * Server-side identity read: who is the person on THIS request, according to Catalyst Native Authentication.
 * Origin: reference app, lib/db/src/catalyst-identity.ts. Guide: ../references/server-identity.md.
 *
 * CHANGE WHEN COPYING: nothing but the two env names and the logger.
 *   APP_CATALYST_PROJECT_ID = the internal project id (Console / Get_Project_By_Id), NOT the ZAID.
 *   APP_HOST               = the AppSail host name, no scheme (cove-<zaid>.development.catalystappsail.in / cove.catalystappsail.in).
 * Call it ONCE per sign-in, to trade the Catalyst identity for your own session. Never on every request
 * (a Catalyst round trip in front of every API call and event stream).
 *
 * PREREQUISITES (not code):
 *  - The AppSail service was CREATED with "catalyst_auth": true in app-config.json. A redeploy neither adds nor
 *    removes it, and the Console API ignores it. [MEASURED 2026-11-11] Without it the gateway hands the app the SAME
 *    credential token for user and admin, which made getCurrentUser() unusable [MEASURED 2026-11-11]; the cookie-forwarded
 *    read below was never tried without it [NOT OBSERVED]. With it on, an anonymous request still arrives as user type
 *    "admin", and the cookie-forwarded read answers 401 for it. [MEASURED 2026-11-13]
 *  - Your server answers 404 for "/baas" before the SPA catch-all (the other half of guard 4 below):
 *      app.use("/baas", (_req, res) => { res.status(404).json({ error: "Not found." }); });
 *
 * RULES ENCODED HERE (Catalyst India DC, Web SDK 4.6.2, zcatalyst-sdk-node 3.4.0):
 *  1. Do NOT use catalyst.initialize(req).userManagement().getCurrentUser() on AppSail. The gateway injects
 *     x-zc-user-cred-type "token"; that call resolves null for a signed-in person (a ticket-type credential
 *     would reach validation, a token-type one gets HTTP 400). [MEASURED 2026-11-11]
 *  2. Ask the gateway the way the browser SDK does: GET /baas/v1/project/<project-id>/project-user/current on
 *     your OWN host, forwarding only the request's Cookie. The gateway decides who the caller is. [MEASURED 2026-11-11]
 *  3. Never trust x-zc-* headers: the gateway APPENDS its value to a client's ("project-user, admin"), so
 *     the attacker's value comes first. Treat them as attacker input. [MEASURED 2026-11-11]
 */

/** Express's Request satisfies this, so the file needs no express dependency. */
export type CatalystRequestLike = { headers: Record<string, string | string[] | undefined> };

export type CatalystIdentity = {
  userId: string;
  /** Catalyst's email for the account. Match YOUR accounts on its lower-cased form, never on a username. */
  email: string;
  firstName: string;
  lastName: string;
  /** Catalyst PROJECT role name ("App User", "App Administrator"), not your app's role. Used only to refuse admins at the door. */
  roleName: string;
  /** role_details.role_id, or "" when absent; the session rule compares it with APP_USER_ROLE_ID. */
  roleId: string;
};

/** The user record, as "data" on the gateway's { status: "success", data } envelope. */
type CurrentUser = {
  user_id?: string | number;
  email_id?: string;
  first_name?: string;
  last_name?: string;
  role_details?: { role_id?: string | number; role_name?: string };
};

const CURRENT_USER_PATH = (projectId: string) => `/baas/v1/project/${projectId}/project-user/current`;

/**
 * Hosts this app is served on, from CONFIGURATION only: APP_HOST first, then APP_ALT_HOSTS (comma-separated).
 * AppSail answers on both its custom host and its "<name>-<zaid>.*" host; Zoho cookies are per host, so the
 * identity read must go to the host the browser actually used, but only if it is one we configured.
 */
export function configuredHosts(): string[] {
  const list = [process.env["APP_HOST"] ?? "", ...(process.env["APP_ALT_HOSTS"] ?? "").split(",")]
    .map((h) => h.trim().toLowerCase().replace(/:443$/, ""))
    .filter(Boolean);
  return [...new Set(list)];
}

/** The request's own host if configured, else APP_HOST. Never an unconfigured, caller-chosen host. */
export function identityHostFor(requestHost: string | undefined): string | undefined {
  const hosts = configuredHosts();
  const h = (requestHost ?? "").trim().toLowerCase().replace(/:443$/, "");
  return hosts.includes(h) ? h : hosts[0];
}

/** The Catalyst user on this request, or null when it carries no usable Catalyst session. */
export async function catalystIdentity(req: CatalystRequestLike): Promise<CatalystIdentity | null> {
  const header = (name: string): string => {
    const v = req.headers?.[name];
    return Array.isArray(v) ? (v[0] ?? "") : String(v ?? "");
  };
  // No cookie, no session to read: an anonymous caller costs no round trip.
  const cookie = header("cookie");
  if (!cookie) { logRefusal("no-cookie"); return null; }

  const projectId = process.env["APP_CATALYST_PROJECT_ID"];
  // The host comes from CONFIGURATION, never from the request. Host is caller-controlled: letting it pick
  // where this read goes lets an attacker point it at their own server and answer with any identity.
  // x-zc-project-domain is not client-settable but is not a resolvable name either: fetch failed with
  // cause.code ENOTFOUND on every attempt until this was the real hostname. [MEASURED 2026-11-11]
  // (An early "AppSail cannot reach its own public host (hairpin)" theory was wrong: that was the ENOTFOUND.)
  const host = identityHostFor(header("host"));
  if (!projectId || !host) { logRefusal("no-project"); return null; }

  try {
    const res = await fetch(`https://${host}${CURRENT_USER_PATH(projectId)}`, {
      // "catalyst-component: true" decides who owns /baas. Two requests, same path, same cookies, same second:
      // with the header the gateway answered (200, full user record); without it the request was routed to
      // THIS app (our own 404 with x-catalyst-function-name). "accept" makes no difference. [MEASURED 2026-11-11]
      headers: { cookie, "catalyst-component": "true", accept: "application/vnd.catalyst.v2+json" },
      redirect: "manual",
      // A sign-in must not hang on a silent gateway.
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) { logRefusal("refused", undefined, res.status); return null; }
    // Guard 4, load-bearing: an SPA catch-all answers any unmatched GET with index.html and a 200 (a cookieless
    // request for this very path was measured returning it), so a 200 alone proves nothing. Require JSON. [MEASURED 2026-11-11]
    if (!(res.headers.get("content-type") ?? "").includes("json")) { logRefusal("not-json"); return null; }

    // Envelope is { "status": "success", "data": {...} } [MEASURED 2026-11-11]. "content" is also accepted
    // because other Catalyst endpoints use that key, and a bare record in case a later answer uses neither. [INFERRED]
    const body = (await res.json()) as { data?: CurrentUser; content?: CurrentUser } | CurrentUser | null;
    const env = body as { data?: CurrentUser; content?: CurrentUser } | null;
    const user = env?.data ?? env?.content ?? (body as CurrentUser | null);
    if (!user) { logRefusal("null-user"); return null; }

    // Load-bearing empty-email guard. An identity with no email cannot be matched to an account, and treating it as a signed-in
    // nobody would be worse than refusing it. Test the EMAIL, never "!user" or user_id: getCurrentUser() was seen resolving for an
    // anonymous caller and user_id can be the truthy string "null". [INFERRED] (seen on getCurrentUser(), not on this read)
    const email = String(user.email_id ?? "").trim();
    if (!email) { logRefusal("no-email"); return null; }
    return {
      userId: String(user.user_id ?? ""),
      email,
      firstName: user.first_name ?? "",
      lastName: user.last_name ?? "",
      roleName: user.role_details?.role_name ?? "",
      roleId: String(user.role_details?.role_id ?? ""),
    };
  } catch (err) {
    // Network failure, or a body that is not JSON after all: not provable, so refuse.
    logRefusal("threw", err);
    return null;
  }
}

/**
 * Why a read came back empty, for the application log. Keep it, thin: every failure path above is silent, and
 * a misconfigured APP_HOST (ENOTFOUND) looked like "this visitor is not signed in" for hours. [MEASURED 2026-11-11]
 * Logs NO header names or values: an identity header holds the token that authenticates the caller, and a
 * Catalyst auth error's message can quote the ticket it rejected.
 */
function logRefusal(
  outcome: "no-cookie" | "no-project" | "refused" | "not-json" | "null-user" | "no-email" | "threw",
  err?: unknown,
  status?: number,
): void {
  console.warn(JSON.stringify({
    level: "warn",
    msg: "Catalyst identity read produced no user",
    outcome,
    status,
    host: process.env["APP_HOST"] ?? "", // not a secret, and the value that makes a DNS failure self-explanatory
    // Node reports every transport failure as "TypeError: fetch failed" and puts the reason on cause. Log a code, never a message.
    causeCode: err ? String((err as { cause?: { code?: unknown } } | null)?.cause?.code ?? "") || undefined : undefined,
    errName: err ? String((err as { name?: unknown } | null)?.name ?? "") : undefined,
  }));
}

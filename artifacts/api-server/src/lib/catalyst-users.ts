import { adminApp, adminConfigured, type UsersApi } from "./catalyst-admin";
import { logger } from "./logger";

/**
 * The one place Cove creates or deletes a Catalyst project user (the Zoho sign-in behind an invite).
 * Adapted from the catalyst-native-auth users seam. Pure rules first, then the network calls.
 */

type CatalystUserRow = Awaited<ReturnType<UsersApi["getAllUsers"]>>[number];

// ---- Pure rules ----------------------------------------------------------------------------------------------

/** Where the invite mail sends the person: APP_INVITE_REDIRECT_URL if valid https, else https://<APP_HOST>/sign-in. */
export function inviteRedirectOf(override: string | undefined, host: string | undefined): { url: string } | { refusal: string } {
  if (!override) return host ? { url: `https://${host}/sign-in` } : { refusal: "Cannot invite: APP_HOST is not set." };
  const refusal = { refusal: "Cannot invite: APP_INVITE_REDIRECT_URL must be an https address of at most 200 characters with no spaces or user info." };
  if (override.length > 200 || /\s/.test(override) || override.includes("\\")) return refusal;
  try {
    const u = new URL(override);
    return u.protocol === "https:" && !u.username && !u.password && /^https:\/\/[^/?#@]+/i.test(override) ? { url: override } : refusal;
  } catch {
    return refusal;
  }
}

/** Adds ?login=<email> so the sign-in page can prefill; a project-domain root becomes /app/index.html (its 302 drops queries). */
export function redirectWithLogin(url: string, email: string): string {
  try {
    const target = new URL(url);
    if (target.pathname === "/") target.pathname = "/app/index.html";
    target.searchParams.set("login", email.trim().toLowerCase());
    return target.toString();
  } catch {
    return url;
  }
}

export function isAlreadyExists(err: unknown): boolean {
  const { code, message } = (typeof err === "object" && err !== null ? err : {}) as { code?: unknown; message?: unknown };
  const c = typeof code === "string" ? code.toUpperCase() : "";
  const m = typeof message === "string" ? message.toLowerCase() : "";
  return c === "DUPLICATE_VALUE" || c === "USER_ALREADY_EXISTS" || m.includes("already exists") || m.includes("duplicate value");
}

/** Why an existing user may not be adopted, or null. ACTIVE with is_confirmed false is a fresh invite: adopt it. */
export function adoptionRefusal(user: CatalystUserRow): string | null {
  const email = user.email_id ?? "";
  const role = user.role_details?.role_name;
  if (/admin/i.test(role ?? "")) return `${email} is a Catalyst administrator account (${role}), which Cove refuses at sign-in. Use a separate address.`;
  if ((user.status ?? "").toUpperCase() === "ACTIVE") return null;
  return `${email} already has a Catalyst user, but it is disabled. Enable it in the Catalyst console under Authentication > Users, then invite again.`;
}

/** Same mailbox? Empty or non-ASCII never matches (toLowerCase folds look-alikes such as the Kelvin sign). */
export function sameEmail(a: string, b: string): boolean {
  const x = (a ?? "").trim();
  const y = (b ?? "").trim();
  return /^[\x21-\x7e]+$/.test(x) && /^[\x21-\x7e]+$/.test(y) && x.toLowerCase() === y.toLowerCase();
}

/** "Ada Lovelace" -> first/last; a one-word name (or the mailbox part) sends no last name. */
export function splitName(name: string, email: string): { first_name: string; last_name?: string } {
  // Catalyst refuses names with punctuation (PATTERN_NOT_MATCHED), e.g. "cove.invite+1": keep letters, digits and spaces.
  const clean = (s: string) => s.replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
  const [first = "", ...rest] = (clean(name) || clean(email.split("@")[0] ?? "") || "Cove").split(" ");
  return rest.length ? { first_name: first, last_name: rest.join(" ") } : { first_name: first };
}

// ---- The seam ------------------------------------------------------------------------------------------------

/** A refusal whose message is safe to show the inviter (400). */
export class CatalystUserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CatalystUserError";
  }
}

let override: UsersApi | null = null;
/** Tests plug a fake in here. */
export const setUsersApi = (api: UsersApi | null): void => {
  override = api;
};

export const catalystUsersActive = (email: string | null | undefined): boolean =>
  (override !== null || adminConfigured()) && /^[^@\s]+@[^@\s]+$/.test((email ?? "").trim());

async function usersApi(): Promise<UsersApi> {
  if (override) return override;
  const app = await adminApp();
  if (!app) throw new CatalystUserError("Catalyst user management is not configured.");
  return app.userManagement();
}

/** Never echo the SDK message: it can quote the token it rejected. */
function failed(what: string, err: unknown): CatalystUserError {
  const { code } = (typeof err === "object" && err !== null ? err : {}) as { code?: unknown };
  const shortCode = typeof code === "string" ? code.slice(0, 64) : undefined;
  logger.warn({ what, code: shortCode }, "Catalyst user call failed");
  return new CatalystUserError(`Catalyst could not ${what}${shortCode ? ` (${shortCode})` : ""}. Add the person in the Catalyst console under Authentication > Users.`);
}

const findUser = async (email: string) => (await (await usersApi()).getAllUsers()).find((u) => sameEmail(u.email_id, email));

/** Creates (or adopts) the invitee's Catalyst App User; Catalyst mails the set-password link. Call BEFORE writing the invite row. */
export async function inviteCatalystUser(email: string, name = ""): Promise<void> {
  if (!catalystUsersActive(email)) return;
  const redirect = inviteRedirectOf(process.env["APP_INVITE_REDIRECT_URL"], process.env["APP_HOST"]);
  if ("refusal" in redirect) throw new CatalystUserError(redirect.refusal);
  const roleId = (process.env["APP_USER_ROLE_ID"] ?? "").trim();
  if (!/^\d{10,}$/.test(roleId)) throw new CatalystUserError("Cannot invite: APP_USER_ROLE_ID (the App User role id) is not set.");
  const details = { ...splitName(name, email), email_id: email.trim().toLowerCase(), role_id: roleId };
  try {
    const users = await usersApi();
    const created = await users
      .registerUser({ platform_type: "web", redirect_url: redirectWithLogin(redirect.url, email) }, details)
      .catch((err: unknown) => {
        if (isAlreadyExists(err)) throw err;
        return users.registerUser({ platform_type: "web", redirect_url: redirect.url }, details);
      });
    const refusal = created?.user_details && adoptionRefusal(created.user_details);
    if (refusal) throw new CatalystUserError(refusal);
  } catch (err) {
    if (err instanceof CatalystUserError) throw err;
    if (!isAlreadyExists(err)) throw failed("create the sign-in", err);
    const existing = await findUser(email).catch((e: unknown) => {
      throw failed("look up the existing sign-in", e);
    });
    if (!existing) throw new CatalystUserError(`${email} already has a Catalyst user outside this project. Invite another address.`);
    const refusal = adoptionRefusal(existing);
    if (refusal) throw new CatalystUserError(refusal);
  }
}

/** Removes the invitee's Catalyst user. Already gone is fine; an unconfirmed delete is an error. */
export async function deleteCatalystUser(email: string): Promise<void> {
  if (!catalystUsersActive(email)) return;
  try {
    const user = await findUser(email);
    if (user && !(await (await usersApi()).deleteUser(user.user_id))) throw new Error("Catalyst did not confirm the delete");
  } catch (err) {
    throw failed("remove the sign-in", err);
  }
}

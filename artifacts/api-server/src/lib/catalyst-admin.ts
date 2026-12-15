import { CatalystStore, sharedMemoryStore, type Store } from "@workspace/datastore";
import { DATA_BACKEND } from "./data-backend";
import { logger } from "./logger";

/**
 * A Catalyst app credentialed with the Self Client refresh token, for work that has no incoming request:
 * user management (invites) and boot-time recovery. Returns null when the Self Client env vars are absent
 * (local dev), so callers can skip quietly.
 */

export type UsersApi = {
  getAllUsers(): Promise<Array<{ user_id: string; email_id: string; status: string; is_confirmed: boolean; role_details?: { role_id?: string; role_name?: string } }>>;
  registerUser(
    cfg: { platform_type: string; redirect_url?: string },
    user: { first_name: string; last_name?: string; email_id: string; role_id?: string },
  ): Promise<{ user_details?: { user_id: string; email_id: string; status: string; is_confirmed: boolean; role_details?: { role_id?: string; role_name?: string } } }>;
  deleteUser(id: string | number): Promise<boolean>;
};

type AdminApp = { userManagement(): UsersApi };

const REQUIRED = ["APP_CATALYST_PROJECT_ID", "APP_CATALYST_ZAID", "APP_SELF_CLIENT_ID", "APP_SELF_CLIENT_SECRET", "APP_SELF_CLIENT_REFRESH_TOKEN"] as const;

export function adminConfigured(): boolean {
  return REQUIRED.every((k) => !!process.env[k]);
}

let appPromise: Promise<AdminApp> | null = null;

export async function adminApp(): Promise<AdminApp | null> {
  if (!adminConfigured()) return null;
  appPromise ??= (async () => {
    // DC hosts must be set BEFORE the SDK is loaded (read at require time; default is .com).
    process.env["X_ZOHO_CATALYST_ACCOUNTS_URL"] ??= process.env["APP_ACCOUNTS_URL"] ?? "https://accounts.zoho.in";
    process.env["X_ZOHO_CATALYST_CONSOLE_URL"] ??= process.env["APP_CONSOLE_URL"] ?? "https://api.catalyst.zoho.in";
    // Variable specifier: the SDK is an external of the bundle and a dependency of @workspace/datastore.
    const specifier = "zcatalyst-sdk-node";
    const mod = (await import(specifier)) as { default?: unknown };
    const sdk = (mod.default ?? mod) as {
      credential: { refreshToken(o: Record<string, string>): object };
      initializeApp(o: Record<string, unknown>): AdminApp;
    };
    const env = (k: (typeof REQUIRED)[number]) => process.env[k] as string;
    return sdk.initializeApp({
      project_id: env("APP_CATALYST_PROJECT_ID"),
      project_key: env("APP_CATALYST_ZAID"),
      environment: process.env["APP_CATALYST_ENV"] ?? "Development",
      credential: sdk.credential.refreshToken({
        client_id: env("APP_SELF_CLIENT_ID"),
        client_secret: env("APP_SELF_CLIENT_SECRET"),
        refresh_token: env("APP_SELF_CLIENT_REFRESH_TOKEN"),
      }),
    });
  })().catch((err: unknown) => {
    appPromise = null;
    throw err;
  });
  return appPromise;
}

/** A Data Store connection that does not depend on a request; null when not configured. */
export async function adminStore(): Promise<Store | null> {
  if (DATA_BACKEND === "memory") return sharedMemoryStore();
  try {
    const app = await adminApp();
    return app ? new CatalystStore(app as never) : null;
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "Admin Catalyst app unavailable");
    return null;
  }
}

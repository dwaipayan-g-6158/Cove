import type { ReactNode } from "react";
import { Show, useClerk, useUser } from "@clerk/react";
import { useGetMe } from "@workspace/api-client-react";

/**
 * Local dev login: when VITE_AUTH_MODE=dev in a dev server build, Clerk is skipped entirely
 * and the API signs every request in as DEV_USER_EMAIL. `import.meta.env.DEV` is false in
 * production builds, so this can never be enabled in a deployed bundle.
 */
export const DEV_AUTH = import.meta.env.DEV && import.meta.env.VITE_AUTH_MODE === "dev";

export interface Account {
  name: string;
  email: string;
  imageUrl?: string;
  createdAt?: Date | null;
}

/** Drop-in for Clerk's <Show>: in dev mode the user is always signed in. */
export function AuthShow({ when, children }: { when: "signed-in" | "signed-out"; children: ReactNode }) {
  if (DEV_AUTH) return when === "signed-in" ? <>{children}</> : null;
  return <Show when={when}>{children}</Show>;
}

function useDevAccount(): Account {
  const { data: me } = useGetMe();
  return { name: me?.name || me?.email || "Dev user", email: me?.email ?? "", imageUrl: me?.imageUrl ?? undefined, createdAt: null };
}

function useClerkAccount(): Account {
  const { user } = useUser();
  return {
    name: user?.fullName || user?.primaryEmailAddress?.emailAddress || "",
    email: user?.primaryEmailAddress?.emailAddress ?? "",
    imageUrl: user?.imageUrl,
    createdAt: user?.createdAt ?? null,
  };
}

/** DEV_AUTH is a build-time constant, so the hook order is stable. */
export const useAccount: () => Account = DEV_AUTH ? useDevAccount : useClerkAccount;

function useDevSignOut() {
  return (opts?: { redirectUrl?: string }) => window.location.assign(opts?.redirectUrl || "/");
}
function useClerkSignOut() {
  const { signOut } = useClerk();
  return (opts?: { redirectUrl?: string }) => signOut(opts);
}

export const useSignOut: () => (opts?: { redirectUrl?: string }) => unknown = DEV_AUTH ? useDevSignOut : useClerkSignOut;

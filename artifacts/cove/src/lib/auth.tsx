import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useGetMe, getGetMeQueryKey } from "@workspace/api-client-react";
import { catalystSignOut, renderSignInForm } from "@/lib/catalyst-client";
import { AuthCard, AuthFrameBox } from "@/components/auth-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { watchRecoveryFrame } from "@/lib/skip-last-password";
import { stepCopy, stepShowsJoin } from "@/lib/auth-step";
import { useAuthFrame } from "@/lib/use-auth-frame";
import { routeNoPasswordLink } from "@/lib/auth-frame";
import { recoverPath } from "@/lib/recovery-url";
import { captureEmailFromFrame, getRememberedEmail } from "@/lib/remembered-email";
import {
  clearBounceGuard,
  clearSigningOut,
  markSigningOut,
  mayPollForSession,
  signingOutAt,
} from "@/lib/catalyst-bounce";
import { clearSpotlightIndex } from "@/lib/spotlight-cache";
import { isNetworkError } from "@/lib/offline-cache";
import { forgetOfflineCopy } from "@/lib/query-client";
import { useRestoreSettled } from "@/lib/use-offline";

/**
 * Local dev login: when VITE_AUTH_MODE=dev in a dev server build, Catalyst is skipped and the API signs every
 * request in as DEV_USER_EMAIL. `import.meta.env.DEV` is false in production builds.
 */
export const DEV_AUTH = import.meta.env.DEV && import.meta.env.VITE_AUTH_MODE === "dev";

export interface Account {
  name: string;
  email: string;
  imageUrl?: string;
  createdAt?: Date | null;
}

/**
 * Signed-in means the Cove session cookie resolves to a user (GET /api/me answers 200). Offline there is no answer at all: the
 * copy of /api/me this device saved stands in for it (see lib/offline-cache.ts), and a 401 or any answer from the server still means signed out.
 */
function useSessionState(): "loading" | "signed-in" | "signed-out" {
  const { isLoading, isError, error, data } = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const restoreSettled = useRestoreSettled();
  if (DEV_AUTH) return "signed-in";
  if (isLoading) return "loading";
  const unreachable = isError && isNetworkError(error);
  if (data && (!isError || unreachable)) return "signed-in";
  if (unreachable && !restoreSettled) return "loading"; // the saved copy is being looked up
  return "signed-out";
}

export function AuthShow({ when, children }: { when: "signed-in" | "signed-out"; children: ReactNode }) {
  const state = useSessionState();
  return state === when ? <>{children}</> : null;
}

export function useAccount(): Account {
  const { data: me } = useGetMe();
  return { name: me?.name || me?.email || "", email: me?.email ?? "", imageUrl: me?.imageUrl ?? undefined, createdAt: null };
}

/** Sign-out order from catalyst-native-auth/sign-out.md: mark, end the Cove session, then end the Zoho session. */
export function useSignOut() {
  const qc = useQueryClient();
  return async (opts?: { redirectUrl?: string }) => {
    if (DEV_AUTH) { window.location.assign(opts?.redirectUrl || "/"); return; }
    markSigningOut();
    clearBounceGuard("signout");
    await forgetOfflineCopy();
    try { await fetch("/api/auth/logout", { method: "POST", credentials: "include" }); } catch { /* still end Zoho */ }
    qc.clear();
    clearSpotlightIndex();
    await catalystSignOut();
  };
}

/** Asks the always-200 status route first, so a signed-out visitor never logs 401s. */
async function zohoSignedIn(): Promise<boolean> {
  const res = await fetch("/api/auth/catalyst-status", { credentials: "include", cache: "no-store" });
  if (!res.ok) return false;
  return ((await res.json()) as { zohoSignedIn?: boolean }).zohoSignedIn === true;
}

/** "ok" (Cove session minted), "refused" (403: not an allowed App User), or "none" (no Zoho session yet). */
async function tryExchange(): Promise<"ok" | "refused" | "none"> {
  if (!(await zohoSignedIn())) return "none";
  const res = await fetch("/api/auth/catalyst-session", { method: "POST", credentials: "include" });
  return res.ok ? "ok" : res.status === 403 ? "refused" : "none";
}

async function exchangeSession(): Promise<boolean> {
  return (await tryExchange()) === "ok";
}

/**
 * Signed out of Cove on a protected page: if a live Zoho session exists (e.g. Zoho's login_redirect just landed here),
 * mint the Cove session and stay; otherwise go to /sign-in. Skipped while a sign-out is in flight.
 */
export function SessionBridge({ fallback }: { fallback: string }) {
  const qc = useQueryClient();
  useEffect(() => {
    let cancelled = false;
    const at = signingOutAt();
    const go = () => { if (!cancelled) window.location.replace(fallback); };
    if (!mayPollForSession(at, performance.timeOrigin)) { go(); return; }
    exchangeSession()
      .then(async (ok) => {
        if (!ok) return go();
        clearBounceGuard("signin");
        await qc.invalidateQueries({ queryKey: getGetMeQueryKey() });
      })
      .catch(go);
    return () => { cancelled = true; };
  }, [qc, fallback]);
  return null;
}

/** Embedded Catalyst sign-in form plus the poll that turns a Zoho session into a Cove session. */
export function CatalystSignIn() {
  const qc = useQueryClient();
  const slotRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    let stopped = false;
    const at = signingOutAt();
    const mayPoll = mayPollForSession(at, performance.timeOrigin);
    if (mayPoll && at !== null) clearSigningOut();

    const done = async () => {
      clearBounceGuard("signin");
      await qc.invalidateQueries({ queryKey: getGetMeQueryKey() });
      // Return to where sign-in was asked from (e.g. the desktop Spotlight window), same-origin paths only.
      const next = new URLSearchParams(window.location.search).get("next");
      const safe = next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\");
      window.location.assign(safe ? next : "/home");
    };

    const poll = async () => {
      while (!stopped && mayPoll) {
        try {
          const outcome = await tryExchange();
          if (outcome === "ok") { await done(); return; }
          if (outcome === "refused") { setRefused(true); return; }
        } catch { /* keep polling */ }
        await new Promise((r) => setTimeout(r, 1500));
      }
    };

    renderSignInForm("cove-signin-slot").catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    void poll();
    return () => { stopped = true; };
  }, [qc]);

  // The SDK never resizes or themes its frame: this sizes the box around it to the (same-origin) frame's content, hides the frame until it is themed,
  // hands it Cove's live colours, names the step on the card, and relays Zoho's toasts.
  const { step, notice } = useAuthFrame(
    () => slotRef.current?.querySelector("iframe"),
    (frame, doc) => {
      watchRecoveryFrame(frame);
      captureEmailFromFrame(frame);
      // An address invited but never confirmed: Zoho's "Set password now" goes to Cove's own themed reset page instead of its bare one.
      // The address comes from the frame's own field, never from the remembered one: /recover presses Next for whatever it is given.
      routeNoPasswordLink(doc, () => window.location.assign(recoverPath(doc.querySelector<HTMLInputElement>("#login_id, input[name='LOGIN_ID']")?.value ?? "")));
      // Prefill the remembered address once so returning users only type their password.
      const input = doc.querySelector<HTMLInputElement>("#login_id");
      const known = getRememberedEmail();
      if (input && known && !input.value && !input.dataset.covePrefilled) {
        input.dataset.covePrefilled = "1";
        input.value = known;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    },
    () => boxRef.current,
  );

  if (refused) {
    return (
      <AuthCard title="No access yet" subtitle="This account is not allowed into Cove. Cove only accepts @zohocorp.com email addresses." />
    );
  }
  const copy = stepCopy(step);
  return (
    <AuthCard title={copy.title} subtitle={copy.subtitle} footer={stepShowsJoin(step) ? <JoinForm /> : undefined}>
      {notice && (
        <p
          role="status"
          className={cn("mb-3 rounded-xl border px-3 py-2 text-left text-sm", notice.kind === "error" ? "border-destructive/30 bg-destructive/10 text-destructive" : "border-primary/20 bg-primary/10 text-foreground")}
          data-testid="text-auth-notice"
        >
          {notice.text}
        </p>
      )}
      {/* 166 px is the first step (email) measured on the live form, so the card does not jump when the frame arrives. */}
      <AuthFrameBox ref={boxRef} initialHeight={166} skeleton={!error}>
        <div id="cove-signin-slot" ref={slotRef} className="h-full w-full" />
      </AuthFrameBox>
      {error && <p className="mt-3 text-center text-sm text-destructive">{error}</p>}
    </AuthCard>
  );
}

/** "New here?" self-join: creates the Zoho sign-in and Catalyst emails a set-password link. */
function JoinForm() {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!open) {
    return (
      <p>
        New here? <button type="button" onClick={() => setOpen(true)} className="text-primary hover:underline" data-testid="button-open-join">Join with your Zoho email</button>
      </p>
    );
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/auth/join", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim() }) });
      const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      setMsg(res.ok ? { ok: true, text: body.message ?? "Check your inbox." } : { ok: false, text: body.error ?? "Could not join right now." });
    } catch {
      setMsg({ ok: false, text: "Could not join right now." });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2" data-testid="form-join">
      <div className="flex gap-2">
        <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@zohocorp.com" className="h-11 flex-1 rounded-xl bg-background/60 text-sm" data-testid="input-join-email" />
        <Button type="submit" disabled={busy || !email.trim()} className="h-11 rounded-xl px-5" data-testid="button-join">{busy ? "Sending…" : "Join"}</Button>
      </div>
      {msg && (
        <p className={`text-center text-xs ${msg.ok ? "text-muted-foreground" : "text-destructive"}`} data-testid="text-join-result">
          {msg.text}
          {msg.ok && (
            <> Nothing arrived, or you already joined?{" "}
              <a href={recoverPath(email)} className="text-primary hover:underline" data-testid="link-join-recover">Get a code instead</a>.
            </>
          )}
        </p>
      )}
    </form>
  );
}

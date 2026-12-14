import { useEffect, useRef, useState } from "react";
import { CoveMark } from "@/components/common";
import { watchRecoveryFrame } from "@/lib/skip-last-password";
import { loginFromLocation, recoveryUrl, zaidFromInit } from "@/lib/recovery-url";
import { captureEmailFromFrame, getRememberedEmail, prefillRecoveryFrame } from "@/lib/remembered-email";

/** Signed-out page for mailed reset links: Zoho's recovery page in a same-origin frame, "last password" step skipped. */
export default function RecoverPage() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [email, setEmail] = useState("");
  const loginRef = useRef("");
  const prefill = useRef({ done: false });

  useEffect(() => {
    // Never ask the Web SDK for the address here: the browser's Zoho session may be someone else's.
    const login = loginFromLocation(window.location.hash, window.location.search) || getRememberedEmail();
    loginRef.current = login;
    setEmail(login);
    fetch("/__catalyst/sdk/init.js", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.text() : ""))
      .then((t) => { const z = zaidFromInit(t); if (z) setSrc(recoveryUrl(window.location.origin, z, login)); else setFailed(true); })
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    if (!src) return;
    const t = window.setInterval(() => {
      const f = frameRef.current;
      watchRecoveryFrame(f);
      prefillRecoveryFrame(f, loginRef.current, prefill.current);
      captureEmailFromFrame(f);
      try {
        const d = f?.contentDocument;
        const h = d?.documentElement?.scrollHeight;
        if (f && h && h > 100) f.style.height = `${h}px`;
        d?.defaultView?.scrollTo(0, 0);
      } catch { /* cross-origin hop */ }
    }, 400);
    return () => window.clearInterval(t);
  }, [src]);

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="glass-strong w-[440px] max-w-full rounded-3xl px-8 pb-6 pt-8 shadow-xl">
        <div className="mb-2 flex flex-col items-center text-center">
          <CoveMark size={44} />
          <h1 className="mt-4 font-display text-2xl font-semibold">Reset your password</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {email
              ? <>We'll email a 7-digit code to <span className="font-medium text-foreground">{email}</span>. Enter it on the next step; check spam if it's slow.</>
              : <>Enter your email first. We'll then email you a 7-digit code to enter on the next step.</>}
          </p>
        </div>
        {failed ? (
          <p className="py-8 text-center text-sm text-destructive">Password reset isn't available here. Use "Forgot Password?" on the sign-in page.</p>
        ) : src ? (
          <iframe ref={frameRef} src={src} title="Reset password" className="block w-full border-0 bg-transparent" style={{ minHeight: 320 }} />
        ) : (
          <div style={{ minHeight: 320 }} />
        )}
        <p className="mt-4 border-t border-border/60 pt-4 text-center text-xs text-muted-foreground">
          Remembered it? <a href="/sign-in" className="text-primary hover:underline">Back to sign in</a>
        </p>
      </div>
    </div>
  );
}

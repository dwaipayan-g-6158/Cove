import { useEffect, useRef, useState } from "react";
import { AuthCard, AuthFrame, AuthFrameBox } from "@/components/auth-card";
import { watchRecoveryFrame } from "@/lib/skip-last-password";
import { loginFromLocation, recoveryUrl, zaidFromInit } from "@/lib/recovery-url";
import { captureEmailFromFrame, getRememberedEmail, prefillRecoveryFrame } from "@/lib/remembered-email";
import { stepCopy } from "@/lib/auth-step";
import { useAuthFrame } from "@/lib/use-auth-frame";
import { cn } from "@/lib/utils";

/** Signed-out page for mailed reset links: Zoho's recovery page in a same-origin frame, "last password" step skipped. */
export default function RecoverPage() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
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

  const { step, notice } = useAuthFrame(
    () => (src ? frameRef.current : null),
    (frame, doc) => {
      watchRecoveryFrame(frame);
      prefillRecoveryFrame(frame, loginRef.current, prefill.current);
      captureEmailFromFrame(frame);
      doc.defaultView?.scrollTo(0, 0);
    },
    () => boxRef.current,
  );

  // This page only ever shows the reset flow, so an unread or sign-in-shaped frame still reads as "reset".
  const first = step === "unknown" || step === "email" || step === "reset-email";
  const copy = stepCopy(first ? "reset-email" : step);
  const subtitle = email && first
    ? <>We'll email a 7-digit code to <span className="font-medium text-foreground">{email}</span>.</>
    : email && step === "reset-code"
      ? <>We sent a 7-digit code to <span className="font-medium text-foreground">{email}</span>. Check spam if it's slow.</>
      : copy.subtitle;

  return (
    <AuthFrame anchored>
      <AuthCard
        title={copy.title}
        subtitle={subtitle}
        footer={first || failed ? <>Remembered it? <a href="/sign-in" className="text-primary hover:underline">Back to sign in</a></> : undefined}
      >
        {notice && (
          <p
            role="status"
            className={cn("mb-3 rounded-xl border px-3 py-2 text-left text-sm", notice.kind === "error" ? "border-destructive/30 bg-destructive/10 text-destructive" : "border-primary/20 bg-primary/10 text-foreground")}
            data-testid="text-auth-notice"
          >
            {notice.text}
          </p>
        )}
        {failed ? (
          <p className="py-4 text-center text-sm text-destructive">Password reset isn't available here. Use "Forgot Password?" on the sign-in page.</p>
        ) : (
          <AuthFrameBox ref={boxRef} initialHeight={160}>
            {src && <iframe ref={frameRef} src={src} title="Reset password" />}
          </AuthFrameBox>
        )}
      </AuthCard>
    </AuthFrame>
  );
}

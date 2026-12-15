/**
 * Which screen of Zoho's embedded sign-in / reset form is showing, so Cove's own card can say the right thing above it.
 * Pure on purpose: the caller reads the ids of the visible marker elements from the frame (lib/auth-frame.ts) and passes them in,
 * so this runs under node:test with no DOM. Marker ids were captured from the live form (docs: .secrets/auth-snapshots, not committed).
 */
export type AuthStep =
  | "email"
  | "password"
  | "code"
  | "mfa"
  | "backup"
  | "captcha"
  | "reset-email"
  | "reset-captcha"
  | "reset-code"
  | "new-password"
  | "password-changed"
  | "unknown";

/** Ids the frame reader looks for. Containers are used for the reset flow (Zoho draws one .recover_sections block at a time). */
export const MARKER_IDS = [
  "terminate_session_div",
  "change_password_div",
  "confirm_otp_div",
  "lookup_div",
  "mfa_totp",
  "mfa_otp",
  "backupcode",
  "captcha",
  "otp",
  "emailverify",
  "emailcheck",
  "password",
  "login_id",
] as const;

/** First match wins; the order puts the most specific screens first. */
export function detectAuthStep(visible: readonly string[]): AuthStep {
  const has = (id: string) => visible.includes(id);
  if (has("terminate_session_div")) return "password-changed";
  if (has("change_password_div")) return "new-password";
  if (has("confirm_otp_div")) return "reset-code";
  if (has("lookup_div")) return has("captcha") ? "reset-captcha" : "reset-email";
  if (has("mfa_totp") || has("mfa_otp")) return "mfa";
  if (has("backupcode")) return "backup";
  if (has("captcha")) return "captcha";
  if (has("otp") || has("emailverify") || has("emailcheck")) return "code";
  if (has("password")) return "password";
  if (has("login_id")) return "email";
  return "unknown";
}

export interface StepCopy { title: string; subtitle: string }

const COPY: Record<AuthStep, StepCopy> = {
  email: { title: "Welcome back", subtitle: "Sign in with your Zoho account." },
  password: { title: "Enter your password", subtitle: "Use your Zoho password to open Cove." },
  code: { title: "Check your email", subtitle: "We sent a one-time code to your Zoho email." },
  mfa: { title: "Two-step verification", subtitle: "Enter the code from your authenticator or phone." },
  backup: { title: "Use a backup code", subtitle: "Enter one of your backup verification codes." },
  captcha: { title: "Quick security check", subtitle: "Type the characters you see to continue." },
  "reset-email": { title: "Reset your password", subtitle: "Enter your Zoho email and we'll send you a code." },
  "reset-captcha": { title: "Quick security check", subtitle: "Type the characters, then we'll email you a reset code." },
  "reset-code": { title: "Check your email", subtitle: "The code can take a minute. Check spam if it's slow." },
  "new-password": { title: "Choose a new password", subtitle: "Pick something unique that you'll remember." },
  "password-changed": { title: "Password updated", subtitle: "You can sign in with your new password." },
  unknown: { title: "Welcome back", subtitle: "Sign in with your Zoho account." },
};

export function stepCopy(step: AuthStep): StepCopy {
  return COPY[step];
}

/** The "New here? Join" row belongs on the first screen only; mid-flow it is noise. */
export function stepShowsJoin(step: AuthStep): boolean {
  return step === "email" || step === "unknown";
}

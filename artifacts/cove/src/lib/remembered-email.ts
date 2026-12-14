import { loginFromLocation } from "@/lib/recovery-url";

/** The last address typed into Zoho's sign-in/recovery frame, so we never ask for it twice. */
const KEY = "cove:last-login";

export function getRememberedEmail(): string {
  try { return loginFromLocation(`#login=${encodeURIComponent(localStorage.getItem(KEY) ?? "")}`, ""); } catch { return ""; }
}

export function rememberEmail(value: string | null | undefined): void {
  const v = loginFromLocation(`#login=${encodeURIComponent((value ?? "").trim())}`, "");
  if (!v) return;
  try { localStorage.setItem(KEY, v); } catch { /* private mode */ }
}

/** Reads the address from a same-origin Zoho frame (sign-in or recovery) and remembers it. */
export function captureEmailFromFrame(frame: HTMLIFrameElement | null | undefined): void {
  try {
    const input = frame?.contentDocument?.querySelector<HTMLInputElement>("#login_id, input[name='LOGIN_ID'], input[type='email']");
    if (input?.value) rememberEmail(input.value);
  } catch { /* cross-origin hop */ }
}

/**
 * Prefills the address in Zoho's recovery frame and presses "Next" once, so the person lands
 * straight on the code step. Returns true once the hand-off has been made.
 */
export function prefillRecoveryFrame(frame: HTMLIFrameElement | null | undefined, login: string, state: { done: boolean }): void {
  if (!login || state.done) return;
  try {
    const doc = frame?.contentDocument;
    const input = doc?.querySelector<HTMLInputElement>("#login_id, input[name='LOGIN_ID']");
    if (!input || !input.offsetParent) return;
    if (!input.value) {
      input.value = login;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    const next = doc!.querySelector<HTMLElement>("#nextbtn, button[type='submit'], .btn.blue");
    if (next && next.offsetParent) { state.done = true; next.click(); }
  } catch { /* cross-origin hop */ }
}

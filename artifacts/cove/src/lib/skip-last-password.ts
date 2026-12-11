/**
 * Zoho's recovery page (shown in the sign-in frame after "Forgot Password?" + CAPTCHA) asks for the
 * "last password you remember" whenever password is an allowed recovery mode. Nothing turns that step off,
 * but its own "Continue to reset password" link (#dont_remember) mails a one-time code to the address
 * instead. We press it as soon as the step appears (from a MutationObserver, so it runs before paint).
 * Pressed only when more than one recovery mode exists; with password as the only mode the same link means
 * "contact support". Fails soft if Zoho renames the ids. See catalyst-native-auth/references/password-reset.md §3.
 */
type RecoveryWindow = Window & { recovery_modes?: { allowed_modes?: unknown } };

function check(doc: Document, win: RecoveryWindow, state: { pressed: boolean }) {
  const section = doc.getElementById("Last_password_div");
  const link = section?.querySelector<HTMLElement>("#dont_remember") ?? null;
  const modes = win.recovery_modes?.allowed_modes;
  if (!section?.offsetParent) { state.pressed = false; return; }
  if (!state.pressed && link && Array.isArray(modes) && modes.length > 1) {
    state.pressed = true;
    link.click();
  }
}

const watched = new WeakSet<Document>();

/** Call repeatedly (e.g. from the frame sizer); attaches once per frame document. */
export function watchRecoveryFrame(frame: HTMLIFrameElement | null | undefined): void {
  let doc: Document | null | undefined;
  try { doc = frame?.contentDocument; } catch { return; } // cross-origin hop: leave it alone
  const win = frame?.contentWindow as RecoveryWindow | null | undefined;
  if (!doc?.documentElement || !win || watched.has(doc)) return;
  watched.add(doc);
  const state = { pressed: false };
  const run = () => { try { check(doc!, win, state); } catch { /* ignore */ } };
  new MutationObserver(run).observe(doc.documentElement, {
    childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"],
  });
  run();
}

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectAuthStep, stepCopy, stepShowsJoin, MARKER_IDS, type AuthStep } from "./auth-step";

describe("detectAuthStep", () => {
  const cases: [string, string[], AuthStep][] = [
    ["email entry", ["login_id"], "email"],
    ["password (email chip is not a marker)", ["password"], "password"],
    ["sign-in email OTP", ["otp"], "code"],
    ["sign-in email OTP via the other form", ["emailverify"], "code"],
    ["email check before OTP", ["emailcheck"], "code"],
    ["authenticator code", ["mfa_totp"], "mfa"],
    ["MFA SMS code", ["mfa_otp"], "mfa"],
    ["backup code", ["backupcode"], "backup"],
    ["captcha on the sign-in form", ["password", "captcha"], "captcha"],
    ["captcha with email entry", ["login_id", "captcha"], "captcha"],
    ["reset: asks for the email", ["lookup_div", "login_id"], "reset-email"],
    ["reset: captcha before the code is sent", ["lookup_div", "captcha"], "reset-captcha"],
    ["reset: enter the emailed code", ["confirm_otp_div"], "reset-code"],
    ["reset: new password", ["change_password_div"], "new-password"],
    ["reset: password changed, terminate sessions", ["terminate_session_div"], "password-changed"],
    ["nothing visible yet", [], "unknown"],
  ];
  for (const [name, ids, want] of cases) it(name, () => assert.equal(detectAuthStep(ids), want));

  it("prefers the most specific screen when several markers are visible", () => {
    assert.equal(detectAuthStep(["login_id", "lookup_div", "confirm_otp_div"]), "reset-code");
    assert.equal(detectAuthStep(["password", "otp"]), "code");
    assert.equal(detectAuthStep(["lookup_div", "change_password_div", "terminate_session_div"]), "password-changed");
  });

  it("ignores ids it does not know", () => {
    assert.equal(detectAuthStep(["recovery_user_info", "nextbtn"]), "unknown");
  });
});

describe("stepCopy", () => {
  it("has a non-empty title and subtitle for every step", () => {
    const steps: AuthStep[] = ["email", "password", "code", "mfa", "backup", "captcha", "reset-email", "reset-captcha", "reset-code", "new-password", "password-changed", "unknown"];
    for (const s of steps) {
      const c = stepCopy(s);
      assert.ok(c.title.length > 0 && c.subtitle.length > 0, s);
    }
  });
  it("names the password-changed and security-check screens", () => {
    assert.equal(stepCopy("password-changed").title, "Password updated");
    assert.equal(stepCopy("captcha").title, "Quick security check");
    assert.equal(stepCopy("reset-captcha").title, "Quick security check");
  });
});

describe("stepShowsJoin", () => {
  it("only on the first screen", () => {
    assert.equal(stepShowsJoin("email"), true);
    assert.equal(stepShowsJoin("unknown"), true);
    assert.equal(stepShowsJoin("password"), false);
    assert.equal(stepShowsJoin("reset-code"), false);
    assert.equal(stepShowsJoin("password-changed"), false);
  });
});

describe("MARKER_IDS", () => {
  it("covers every id detectAuthStep reads", () => {
    for (const id of ["terminate_session_div", "change_password_div", "confirm_otp_div", "lookup_div", "mfa_totp", "mfa_otp", "backupcode", "captcha", "otp", "emailverify", "emailcheck", "password", "login_id"]) {
      assert.ok((MARKER_IDS as readonly string[]).includes(id), id);
    }
  });
});

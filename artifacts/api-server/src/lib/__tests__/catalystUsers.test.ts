import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  adoptionRefusal, CatalystUserError, deleteCatalystUser, inviteCatalystUser, inviteRedirectOf, redirectWithLogin, sameEmail, setUsersApi, splitName,
} from "../catalyst-users";
import type { UsersApi } from "../catalyst-admin";

type Row = Awaited<ReturnType<UsersApi["getAllUsers"]>>[number];

function fake(opts: { existing?: Row[]; registerError?: unknown } = {}) {
  const calls: { register: unknown[]; deleted: string[] } = { register: [], deleted: [] };
  const api: UsersApi = {
    async getAllUsers() { return opts.existing ?? []; },
    async registerUser(cfg, user) {
      calls.register.push({ cfg, user });
      if (opts.registerError) throw opts.registerError;
      return { user_details: { user_id: "1", email_id: user.email_id, status: "ACTIVE", is_confirmed: false, role_details: { role_name: "App User" } } };
    },
    async deleteUser(id) { calls.deleted.push(String(id)); return true; },
  };
  setUsersApi(api);
  return calls;
}

describe("catalyst-users rules", () => {
  it("builds the invite redirect", () => {
    assert.deepEqual(inviteRedirectOf(undefined, "cove.example.in"), { url: "https://cove.example.in/sign-in" });
    assert.ok("refusal" in inviteRedirectOf(undefined, undefined));
    assert.ok("refusal" in inviteRedirectOf("http://x.in/", "h"));
    assert.ok("refusal" in inviteRedirectOf("https://a@x.in/", "h"));
    assert.equal(redirectWithLogin("https://p.in/", "A@B.com"), "https://p.in/app/index.html?login=a%40b.com");
  });
  it("matches emails strictly and splits names", () => {
    assert.ok(sameEmail("A@b.com", "a@B.com"));
    assert.ok(!sameEmail("", ""));
    assert.ok(!sameEmail("\u212Aa@b.com", "ka@b.com"));
    assert.deepEqual(splitName("", "ada@x.com"), { first_name: "ada" });
    assert.deepEqual(splitName("Ada King Lovelace", "a@x"), { first_name: "Ada", last_name: "King Lovelace" });
  });
  it("refuses admins and disabled users", () => {
    assert.equal(adoptionRefusal({ user_id: "1", email_id: "a@b.c", status: "ACTIVE", is_confirmed: false }), null);
    assert.match(adoptionRefusal({ user_id: "1", email_id: "a@b.c", status: "DISABLED", is_confirmed: true })!, /disabled/);
    assert.match(adoptionRefusal({ user_id: "1", email_id: "a@b.c", status: "ACTIVE", is_confirmed: true, role_details: { role_name: "App Administrator" } })!, /administrator/);
  });
});

describe("inviteCatalystUser", () => {
  beforeEach(() => {
    process.env.APP_HOST = "cove.example.in";
    process.env.APP_USER_ROLE_ID = "31210000001765426";
    delete process.env.APP_INVITE_REDIRECT_URL;
  });
  afterEach(() => setUsersApi(null));

  it("registers an App User with the role and a login-carrying redirect", async () => {
    const calls = fake();
    await inviteCatalystUser("New@Example.com");
    const { cfg, user } = calls.register[0] as { cfg: { redirect_url: string }; user: { email_id: string; role_id: string } };
    assert.equal(user.email_id, "new@example.com");
    assert.equal(user.role_id, "31210000001765426");
    assert.match(cfg.redirect_url, /login=new%40example\.com/);
  });

  it("adopts an existing active user on DUPLICATE_VALUE", async () => {
    fake({ registerError: { code: "DUPLICATE_VALUE" }, existing: [{ user_id: "9", email_id: "x@y.com", status: "ACTIVE", is_confirmed: true }] });
    await inviteCatalystUser("x@y.com");
  });

  it("refuses a duplicate outside the project, and a missing role id", async () => {
    fake({ registerError: { code: "DUPLICATE_VALUE" } });
    await assert.rejects(inviteCatalystUser("x@y.com"), CatalystUserError);
    process.env.APP_USER_ROLE_ID = "";
    fake();
    await assert.rejects(inviteCatalystUser("x@y.com"), /APP_USER_ROLE_ID/);
  });

  it("hides SDK messages behind a short code", async () => {
    fake({ registerError: { code: "OAUTH_SCOPE_MISMATCH", message: "token 1000.secret rejected" } });
    await assert.rejects(inviteCatalystUser("x@y.com"), (e: Error) => e instanceof CatalystUserError && !e.message.includes("secret") && e.message.includes("OAUTH_SCOPE_MISMATCH"));
  });

  it("deletes the matching user", async () => {
    const calls = fake({ existing: [{ user_id: "42", email_id: "gone@y.com", status: "ACTIVE", is_confirmed: false }] });
    await deleteCatalystUser("GONE@y.com");
    assert.deepEqual(calls.deleted, ["42"]);
  });
});

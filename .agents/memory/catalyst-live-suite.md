# Running the live Catalyst suite (and what not to publish)

- The repo is **public**. Sweep docs and specs must not name the owner's real groups, bookmark hosts or intranet hosts; say "one of the owner's groups". Test screenshots under `docs/sweep/shots/` show real tiles: they stay local (listed in `.git/info/exclude`, never staged). Pushing sends history, not just the tip, so redact before committing, not after.
- Run: `npx playwright test -c playwright.catalyst.config.ts <files> --workers=1 --output <dir outside the repo>` with `CATALYST_STATE_SUPERADMIN` / `CATALYST_STATE_USER` pointing at `.secrets/state-*.json`. The sweep specs share account-wide settings, so never run them concurrently. Leave `COVE_ALLOW_ACCOUNT_WIDE` and `COVE_SWEEP_AI` unset unless the state is the regular user's.
- Specs are serial and build on each other: `-g D04` alone fails because the group is made by G01. Use `-g "G01|D04"`.
- A risky first run of an UI action (drag and drop reorders groups when it misses) goes through the regular user's state, by pointing `CATALYST_STATE_SUPERADMIN` at `state-user.json`.
- Playwright counts an expected failure (`test.fail`) as passed; the list reporter prints it with ✘. Exit code 0 means green.
- Clean-up check: `GET /api/groups` against `.secrets/baseline-superadmin-groups.json` (counts are the `n` field), plus `/api/dials?q=E2E`, `/api/workspaces`, `/api/tokens` for leftovers.
- Login-screen spec (`catalyst-auth-ui`) looks up an address; Zoho CAPTCHAs repeated lookups, so run it once, not in a loop, and report a CAPTCHA skip as skipped.
- Deploy order that worked: `write-app-config.mjs` (output to /dev/null, it holds secrets) → `pnpm run build` → `timeout 540 catalyst deploy --only appsail </dev/null` → curl `/` and check `x-powered-by` is gone.

# Cove → Zoho Catalyst Feature Parity Report (Development)

Project `31210000001793224` · org `60066539659` · Dev URL `https://cove-50048971132.development.catalystappsail.in`

| Localhost | Catalyst | Verified |
|---|---|---|
| Vite dev server + `/api` proxy | Single AppSail service, Express serves `/api` + `dist/public` | ✅ smoke spec |
| SPA fallback (Vite) | `app.get(/.*/)` → `index.html` | ✅ 15 deep links return 200 shell |
| Postgres / dev store | Data Store, 22 tables | ✅ CRUD specs |
| `.data/storage` | Stratus bucket `cove-assets-1793224` | ✅ thumbnails served |
| `AUTH_MODE=dev` | Native Auth (embedded), App User role `31210000001793230`, ZAID `50048971132` | ✅ manual, both roles |
| Local Chrome capture | SmartBrowz grid, `realPageCapture` setting (off by default) | ✅ on/off manual + settings spec |
| Superadmin vault | `COVE_SUPERADMIN_EMAILS` | ✅ manual (superadmin), spec (regular user 404) |
| User data isolation | Per-user Data Store rows | ✅ roles spec |
| PWA manifest / SW | Same files from AppSail | ✅ smoke spec |
| Password reset | `/recover` and the in-frame "Forgot Password?" flow, styled by the v12 sheets | ✅ live up to the CAPTCHA; later steps previewed (see `.agents/memory/catalyst-auth-frame.md`); completing a reset needs a mailed code |
| Sign-in / reset screens | One Cove card (`AuthCard`) around Zoho's own form; step-aware titles, live theme + dark mode into the frame, frame hugs its content | ✅ `catalyst-auth-ui.spec.ts` (light, dark, 390px) |

## Automated suites
`npx playwright test -c playwright.catalyst.config.ts` (`CATALYST_BASE_URL`, `CATALYST_STATE_SUPERADMIN`, `CATALYST_STATE_USER`; `COVE_ALLOW_ACCOUNT_WIDE=1` for the guarded Import/Restore tests, `COVE_SWEEP_AI=1` to spend one real Assistant question).
- `catalyst-smoke.spec.ts`, `catalyst-roles.spec.ts`, `catalyst-happy-path.spec.ts`, `catalyst-access.spec.ts`: the earlier suite.
- `catalyst-auth-ui.spec.ts`: anonymous login-screen checks; skips (does not fail) when Zoho CAPTCHAs repeated address lookups.
- Sweep specs (see `docs/catalyst-feature-sweep.md`): `catalyst-speed-dial`, `catalyst-find-links`, `catalyst-settings-data`, `catalyst-access-sweep`. Bugs still open are marked `test.fail` and say why.
- Run sign-in-dependent specs one at a time: they share the account and flip account-wide settings for seconds.

## Known items
- Desktop tray probe errors on `/settings` (`127.0.0.1:47615–47617`) also occur on localhost.
- The old short Development host (`cove.development.catalystappsail.in`) was deleted by the owner on 2026-12-15. `APP_HOST` is the `cove-<zaid>` host and the Join mail redirect defaults to it. Catalyst accepted an invite with that `redirect_url` on 2026-12-15 (test user deleted); the mail's link target itself was not read (see `.agents/memory/hosting-urls.md`).
- No Content-Security-Policy; CORS reflects any Origin with credentials (not exploitable today; the extension and desktop app depend on it).
- No third-party API keys configured; AI features stay off as on localhost without keys.
- Localhost baseline was not recorded with Playwright.

## Production checklist
0. Redeploys of the auth sheets: bump `AUTH_CSS_VERSION` in `lib/recovery-url.ts` and the `?v=` in `catalyst-auth.css` / `catalyst-recovery.css` together (12 now).
1. Run `write-app-config.mjs` with Production project values and Prod ZAID (from Prod `init.js`).
2. Add the Prod host to Authorized Domains; invite both users in Production.
3. Create SmartBrowz/Stratus equivalents for Production if not shared.
4. `catalyst deploy --only appsail` in Production, then run the Catalyst suite with `CATALYST_BASE_URL=https://cove.catalystappsail.in`.

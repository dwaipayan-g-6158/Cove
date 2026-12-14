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
| Password reset | `/recover` with remembered email | ✅ manual up to CAPTCHA |

## Automated suites
`npx playwright test -c playwright.catalyst.config.ts` (`CATALYST_BASE_URL`, `CATALYST_STATE_SUPERADMIN`, `CATALYST_STATE_USER`).
- `catalyst-smoke.spec.ts` — 19/19 pass
- `catalyst-roles.spec.ts`, `catalyst-happy-path.spec.ts` — 5/5 pass as regular user; superadmin spec skipped (no saved session)

## Known items
- Desktop tray probe errors on `/settings` (`127.0.0.1:47615–47617`) also occur on localhost.
- Short host `cove.development.catalystappsail.in` still held by the deleted project; rename later.
- No third-party API keys configured; AI features stay off as on localhost without keys.
- Localhost baseline was not recorded with Playwright.

## Production checklist
1. Run `write-app-config.mjs` with Production project values and Prod ZAID (from Prod `init.js`).
2. Add the Prod host to Authorized Domains; invite both users in Production.
3. Create SmartBrowz/Stratus equivalents for Production if not shared.
4. `catalyst deploy --only appsail` in Production, then run the Catalyst suite with `CATALYST_BASE_URL=https://cove.catalystappsail.in`.

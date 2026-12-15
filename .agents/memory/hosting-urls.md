# Hosting URLs

- **Development, the host that works: https://cove-50048971132.development.catalystappsail.in** (the `cove-<zaid>` host). Deploy with `node scripts/write-app-config.mjs cove-50048971132.development.catalystappsail.in` (the first argument is `APP_HOST`; any further arguments become `APP_ALT_HOSTS`). It is the only Development host: the old short host `cove.development.catalystappsail.in` was deleted by the owner on 2026-12-15 and must not be referenced again.
- Production: https://cove.catalystappsail.in (`APP_HOST=cove.catalystappsail.in`, ZAID `50048869152`); its short host also answered 400 on GET /api/healthz when probed. Production settings are edited in the console (Environment Variables → Production); Development deploys overwrite only Development.
- The old `cove-50048824983.*` hosts are replaced. Share links and the extension URL use `window.location.origin`, i.e. whichever host the user is on.

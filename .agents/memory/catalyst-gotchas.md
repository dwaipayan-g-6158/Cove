# Catalyst gotchas (learned the hard way)

- **CORS preflight is answered by the AppSail gateway without `Access-Control-Allow-*` headers.** Browser-extension requests with an `Authorization` header fail as "Can't reach your Cove". Fix: the extension declares `host_permissions` for `https://*.catalystappsail.in/*` (and requests optional permissions for self-hosted URLs on Connect) so Chrome skips CORS. Don't try to fix it server-side.
- **GitHub API rate-limits Catalyst's shared outbound IPs (403).** `GET api.github.com/.../releases/latest` fails on AppSail. `routes/desktop.ts` falls back to the public `github.com/<repo>/releases/latest` redirect, reads the tag, and builds asset URLs from the workflow's file names. Logs show `desktop: GitHub release lookup failed` (warn) — expected, not a bug.
- **Release asset timestamps lie** (re-uploads look newer). Pick installers by the version in the file name.
- **Bundled pino worker path**: `build.mjs` rewrites the absolute build path for `thread-stream-worker.mjs` to runtime `__dirname`. Symptom if it regresses: `Cannot find module '/catalyst/C:\...\dist/thread-stream-worker.mjs'` at startup.
- **Production is a separate world**: own user list (invite users there), own Data Store rows, own env vars (set in console with Production selected). "Deploy to Production" copies code + config but keeps Production env vars.
- **Extension new-tab tile styles** (`flip`, `logo`, `badge`, `reveal`, `spotlight`, `classic`) mirror the app's `dialStyle` setting; `dialTile` must go through `dialFace`.

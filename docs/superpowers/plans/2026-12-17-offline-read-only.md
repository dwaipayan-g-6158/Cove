# Offline, read-only: plan

Spec: docs/superpowers/specs/2026-12-17-offline-read-only-design.md

## Task 1: the snapshot (pure logic, TDD)
`artifacts/cove/src/lib/offline-cache.ts` and `offline-cache.test.ts`.
- `isOfflineQuery(key)`: allow-list prefix match; `/api/vault/…`, `/api/tokens`, `/api/ai/…` are not stored.
- `saveSnapshot(qc, store, now)`: needs `/api/me` data (its email names the owner); stores only successful, allow-listed queries.
- `restoreSnapshot(qc, store, now, maxAge)`: hydrates; ignores and deletes a snapshot older than 7 days or of another version; never throws.
- `startPersisting(qc, store, {delay})`: saves 1 s after the last *success*; a restore must not renew `savedAt`.
- `isNetworkError(e)`.
Expected: the new tests fail before the module exists, pass after.

## Task 2: offline mode (injectable, TDD)
`artifacts/cove/src/lib/offline-mode.ts` and test. `createOfflineMode({qc, store, online, probe, every})`: a network error marks offline, restores once, starts the probe; a probe success marks online and stops; a 401 on `/api/me` clears the store; `restore()` is shared.

## Task 3: wiring
- `lib/offline-store.ts`: the IndexedDB store (`cove-offline`), a no-op when IndexedDB is missing.
- `lib/query-client.ts`: the one QueryClient (moved out of App.tsx), its QueryCache `onError` → offline mode, mutations `networkMode: "always"`.
- `main.tsx`: if the browser is offline at start, restore before the first draw (capped at 2 s).
- `lib/auth.tsx` and `App.tsx`: one rule for "signed in" (data present, and no error or a network error); "loading" while a restore is pending after a network error.
- Sign-out and the 401 path wipe the snapshot. `errMessage` says "You're offline". `OfflineBanner` in `shell.tsx`.

## Task 4: browser tests on the production build (e2e/pwa.spec.ts)
1. Visit /library online (seeded link), wait for the snapshot, go offline, open a new page at /library: the link is there, the banner shows, no sign-in page.
2. Offline, a write (e.g. add a link) shows the offline message and changes nothing.
3. "Online" but `/api/**` aborted: same result (the lie-fi path); unblock it and the banner goes away.
4. Sign out: the snapshot is gone (the IndexedDB database has no snapshot).
Each must fail first against the code before the wiring.

## Task 5: docs
README bullet; the spec's limits copied into the PR body.

## Review Focus
- A snapshot must never outlive a sign-out, a user switch or a 401; and never be written from restored (old) data.
- Nothing from the Vault, tokens or the assistant is stored.
- `/api/me` failing for a reason other than the network (401, 403, 500) must still mean signed out / error, not offline.
- No loop: offline mode ↔ the query retries; the probe stops once online.

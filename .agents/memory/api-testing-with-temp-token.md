---
name: Testing the API without a browser
description: How to curl signed-in Cove endpoints, and the cleanup that must follow.
---
Signed-in pages can't be screenshotted (Clerk, invite-only). To exercise the API, insert a temporary row in `api_tokens` (sha256 of a `cove_…` value) for the owner, call `http://localhost:80/api/...` with `Authorization: Bearer`, then delete the token row.

**Why:** the dev DB is Giri's real library. Test side effects stick (e.g. creating then deleting a test workspace once left an empty "Home" group behind).

**How to apply:** prefer read-only calls; delete every test dial/workspace/group you create and re-check group counts afterwards.

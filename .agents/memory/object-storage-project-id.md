---
name: Object storage project id quirk
description: Why the GCS client in api-server uses a non-empty dummy projectId
---
With @google-cloud/storage v9 and Replit's sidecar `external_account` credentials, an empty `projectId` makes every object call (exists, getMetadata, simple uploads) fail with "Unable to detect a Project Id". Resumable uploads happened to work, which hid the problem.

**Why:** v9 auto-detects the project id when it is falsy, and the sidecar audience carries no project. Object operations never use it.

**How to apply:** keep `projectId` set to any non-empty string (currently `'replit'`) in the Storage constructor. If someone re-copies the object-storage template, reapply this.

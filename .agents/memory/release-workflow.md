# Release workflow: user tests before Production

- Ship changes to **Development** only (build, test, commit, push, deploy to dev).
- **Never deploy to Production on my own.** The user tests on Development first and explicitly says when to roll to Production.
- Pending Production rollout (invite removal + @zohocorp.com-only access, up to `7105d04`), once the user gives the go-ahead:
  1. Check `COVE_SUPERADMIN_EMAILS` in Production: only `@zohocorp.com` addresses or `dwaipayan.g@zohotest.com`. Show the list before changing anything.
  2. Deploy to Production.
  3. Smoke-check: `dwaipayan.g@zohotest.com` activated, superadmin can open the vault, gmail refused at join, `/api/invites` 404 when signed in.
  4. Only after the deploy: drop the `invites` table and the `users.invited_by` column in Production's Data Store (Console, via Playwright). This permanently deletes their data.

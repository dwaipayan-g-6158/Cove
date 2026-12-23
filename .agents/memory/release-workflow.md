# Release workflow: user tests before Production

- Ship changes to **Development** only (build, test, commit, push, deploy to dev).
- **Never deploy to Production on my own.** The user tests on Development first and explicitly says when to roll to Production.
- Invite removal + @zohocorp.com-only access is rolled out. Checked in Production on 2026-12-24: no `invites` table, no `users.invited_by` column, `COVE_SUPERADMIN_EMAILS` has only an @zohocorp.com address. The signed-in smoke checks were not re-run.

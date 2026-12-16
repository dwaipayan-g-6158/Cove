# Glossary

Words Cove uses in code, API and UI. Use these terms as written.

- **Dial**: one saved link (the `dials` table, `Dial` in the API). Code and API names say "dial"; the UI may say "link".
- **Group**: a named set of dials on Home, inside one workspace. A group can be password-locked or have a public share link.
- **Workspace**: a user's own set of groups plus a wallpaper (for example Work, Personal). One is active at a time (kept in prefs). Home, the move dialog and the extension new tab show only the active workspace; Library, collections, search and the assistant span all of them.
- **Inbox**: dials saved to read later (`dials.inbox` is true). Filing a dial into a group clears it.
- **Archive**: dials with no group and `inbox` false. They appear in Library only.
- **Collection**: a named list of dials that can come from any group, many-to-many with dials.
- **Restore point**: a saved snapshot of a user's library. Metadata sits in `restore_points`, the snapshot JSON in Stratus. Thumbnails are never deleted because restore points refer to them.
- **Vault**: the hidden, view-only `/vault` area for superadmins (`COVE_SUPERADMIN_EMAILS`): people, their libraries, an audit log.
- **Spotlight**: the launcher panel. Ctrl/Cmd+K inside the app; the global shortcut and tray window (`/spotlight`) in the desktop app.

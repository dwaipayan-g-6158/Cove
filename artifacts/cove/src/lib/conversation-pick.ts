/**
 * Which conversation the Assistant should open by itself, or null for none.
 * Only the first loaded list auto-opens its newest conversation; after that a null activeId
 * means the user asked for a new conversation, so it stays blank.
 */
export function conversationToAutoOpen(activeId: string | null, ids: string[] | undefined, autoOpened: boolean): string | null {
  if (autoOpened || activeId || !ids?.length) return null;
  return ids[0];
}

/** After deleting the open conversation, open the newest one that is left (the list may still hold the deleted one). */
export function conversationAfterDelete(ids: string[] | undefined, deletedId: string): string | null {
  return ids?.find((id) => id !== deletedId) ?? null;
}

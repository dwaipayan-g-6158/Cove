// Home drag-and-drop ids: group tabs are "g-<groupId>", tiles use the dial's ROWID string as is.
type DndId = string | number;

export const isGroupTabId = (id: DndId) => String(id).startsWith("g-");
export const isTileId = (id: DndId) => !isGroupTabId(id);

/** [from, to] for arrayMove, or null when either id is not in the list or they are the same. */
export function moveIndices(ids: string[], activeId: DndId, overId: DndId): [number, number] | null {
  const from = ids.indexOf(String(activeId));
  const to = ids.indexOf(String(overId));
  if (from < 0 || to < 0 || from === to) return null;
  return [from, to];
}

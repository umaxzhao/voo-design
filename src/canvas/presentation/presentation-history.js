/** Store entries for workspace page management, owned by the workflow history. */
const PAGE_MANAGEMENT_ACTIONS = new Set(["page.delete", "page.rename", "page.reorder"]);

/** Route page management and the focused page's content through the same controls. */
export function presentationHistoryTarget(
  state,
  ownerId,
  engine,
  direction,
  activePageIds = [],
) {
  const stack = direction === "redo" ? state.redoStack : state.undoStack;
  const record = stack?.at(-1);
  const entry = record?.entry ?? record;
  const ownsPageEdit =
    ownerId &&
    entry?.actionId === "workflow.presentation.edit" &&
    entry.presentationOwnerId === ownerId;
  const ownsArtboardMove =
    entry?.actionId === "workflow.editor.moveArtboard" &&
    activePageIds.includes(entry.artboardNodeId);
  const ownsArtboardDelete =
    entry?.actionId === "workflow.editor.deleteArtboard" &&
    (activePageIds.includes(entry.artboardNodeId) ||
      (Array.isArray(entry.previousEditingNodeIds) &&
        entry.previousEditingNodeIds.some((id) => activePageIds.includes(id))));
  const ownsComponentCreate =
    entry?.actionId === "workflow.editor.createComponent" &&
    Array.isArray(entry.previousEditingNodeIds) &&
    entry.previousEditingNodeIds.some((id) => activePageIds.includes(id));
  // Page entries are workspace operations rather than one page's content, so
  // they belong to the store whichever page is focused.
  const ownsPageManagement = PAGE_MANAGEMENT_ACTIONS.has(entry?.actionId);
  if (
    !ownsPageEdit &&
    !ownsArtboardMove &&
    !ownsArtboardDelete &&
    !ownsComponentCreate &&
    !ownsPageManagement
  )
    return "editor";
  // Older page entries carry no timestamp; they are the newest action when
  // they sit on top of the stack, so compare them as such.
  const entryTime = Number.isFinite(entry.timestamp) ? entry.timestamp : Infinity;
  const index = engine?.getCurrentHistoryIndex?.() ?? 0;
  const entries = engine?.getHistoryEntries?.() ?? [];
  if (direction === "undo") {
    if (
      !engine?.canUndo?.() ||
      (entries[index]?.timestamp ?? 0) <= entryTime
    )
      return "workflow";
  } else if (
    !engine?.canRedo?.() ||
    (entries[index + 1]?.timestamp ?? Infinity) >= entryTime
  ) {
    // A new content edit after a page undo starts a new branch.
    if (index === 0 || (entries[index]?.timestamp ?? 0) <= entryTime)
      return "workflow";
  }
  return "editor";
}

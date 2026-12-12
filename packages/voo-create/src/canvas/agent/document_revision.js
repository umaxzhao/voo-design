/**
 * A cheap revision token for one editor document, used to detect a stale
 * agent base before a mutation overwrites another bot's change.
 *
 * The editor already keeps an undo history; the id of the current entry is a
 * stable token that changes on every commit and on undo/redo. Editors without
 * a history API return null, which disables the guard for them.
 */
export function readDocumentRevision(editor) {
  if (!editor) return null;
  try {
    const entries = editor.getHistoryEntries?.();
    const index = editor.getCurrentHistoryIndex?.();
    if (Array.isArray(entries) && Number.isInteger(index) && index >= 0) {
      return entries[index]?.id ?? `${entries.length}:${index}`;
    }
  } catch {
    // Revision is best-effort: a broken history must not block tool calls.
  }
  return null;
}

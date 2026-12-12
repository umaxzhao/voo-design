import { getRecentFiles } from "./recent_files.js";
import { loadDraftBytes } from "./draft_store.js";

// Store only the identity here. Keep the full project and its assets in IndexedDB.
const key = "voo.reloadDraft.v1";

export function rememberDraft(state) {
  try {
    const entry = state.activeDocumentId && !state.welcomeOpen && !state.filePath && !state.fileHandle &&
      getRecentFiles().find(item => !item.path && item.name === state.fileName);
    if (entry?.id) sessionStorage.setItem(key, entry.id);
    else sessionStorage.removeItem(key);
  } catch { /* Storage may be disabled. */ }
}

export function reloadEntry() {
  try {
    if (performance.getEntriesByType("navigation")[0]?.type !== "reload") return null;
    const id = sessionStorage.getItem(key);
    return id && getRecentFiles().find(item => !item.path && item.id === id);
  } catch { return null; }
}

export async function restoreReloadEntry(entry, current) {
  const draft = await loadDraftBytes(entry.id);
  if (!draft?.bytes || !current()) return false;
  const { openVooProject } = await import("./project_io.js");
  const store = current();
  if (!store) return false;
  let restored = false;
  await openVooProject({
    store: { ...store, loadVooProject(data) {
      const target = current();
      if (!target) return;
      target.loadVooProject(data);
      restored = true;
    } },
    pickedSource: { bytes: draft.bytes, name: entry.name, path: null },
  });
  return restored;
}

export function unusedDraftLabel() {
  const names = new Set(getRecentFiles({ includeTrashed: true }).map(item => item.name));
  let label = "Untitled";
  for (let i = 2; names.has(label + ".voo"); i++) label = "Untitled (" + i + ")";
  return label;
}

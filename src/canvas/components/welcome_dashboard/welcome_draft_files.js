/**
 * Drafts are local unsaved copies, never workspace files. A saved file stays
 * discoverable in Recents even when it lives at the workspace root.
 */
export function collectDraftFiles(workspaceFiles, recentDrafts) {
  const workspacePaths = new Set();
  const workspaceIds = new Set();
  const workspaceNames = new Set();

  for (const file of workspaceFiles) {
    if (file.path) workspacePaths.add(file.path);
    if (file.id) workspaceIds.add(file.id);
    if (file.name) workspaceNames.add(file.name);
  }

  const drafts = [];

  for (const recent of recentDrafts) {
    if (recent.folder) continue;
    // A recent entry explicitly marked as saved is not a draft, even when the
    // host has no path for it (for example a browser download). Legacy rows
    // without the marker are drafts only when they have no path.
    if (recent.isDraft === false) continue;
    if (recent.isDraft == null && recent.path) continue;
    if (recent.path && (workspacePaths.has(recent.path) || workspaceIds.has(recent.path))) continue;
    if (recent.id && workspaceIds.has(recent.id)) continue;
    if (!recent.path && recent.name && workspaceNames.has(recent.name)) continue;
    if (drafts.some((file) => sameFile(file, recent))) continue;
    drafts.push({ ...recent, folder: null, isDraft: true });
  }

  return drafts;
}

function sameFile(left, right) {
  if (left.path && right.path) return left.path === right.path;
  if (left.id && right.id) return left.id === right.id;
  return Boolean(left.name && left.name === right.name);
}

import { isVooBinary } from "../../store/voo_binary.js";
import { addRecentFile } from "../../store/recent_files.js";
import { readAppProject, DRAFT_MISSING_KEY } from "./open_recent.js";

export function projectLocationKey(item) {
  if (item.path) return "welcome.location.onDisk";
  return item.isDraft ? "welcome.location.appDraft" : "welcome.location.inApp";
}

// Identity for an on-disk file is its full path. A second file or an app
// snapshot with the same name must remain independently selectable.
export function mergeWorkspaceRecents(files, recents) {
  const merged = [...files];
  const seen = new Set(files.map(file => file.path || `app:${file.name}`));
  for (const item of recents) {
    const key = item.path || `app:${item.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

/** Uses the same stored bytes as Open Recent and leaves the app copy recoverable. */
export async function saveAppProjectCopy(item, desktop) {
  const bytes = await readAppProject(item);
  if (!bytes?.byteLength) return { key: DRAFT_MISSING_KEY };
  const input = item.name || "Untitled.voo";
  const name = isVooBinary(bytes) ? input.replace(/(?:\.[a-z0-9]+)?$/i, ".voo") : input;
  const extension = name.match(/\.([a-z0-9]+)$/i)?.[1];
  const filePath = await desktop.saveFileDialog({
    defaultPath: extension ? name : `${name}.voo`,
    filters: [{ name: "Design project", extensions: [extension || "voo"] }],
  });
  if (!filePath) return { canceled: true };
  if (await desktop.writeFileBytes(filePath, bytes) === false) throw new Error("The file could not be written.");
  addRecentFile({
    name: filePath.split("/").pop(),
    path: filePath,
    size: bytes.byteLength,
    category: item.category,
    preview: item.preview,
    preservePathless: true,
  });
  return { filePath };
}

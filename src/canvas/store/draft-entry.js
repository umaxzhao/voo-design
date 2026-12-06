import { getRecentFiles } from "./recent_files.js";

function stripVooExt(name) {
  return String(name || "").trim().replace(/\.voo$/i, "").toLowerCase();
}

/** Finds the recent entry of an unsaved document; matches exact name or .voo-normalized name. */
export function findDraftEntry(fileName) {
  if (!fileName) return null;
  const list = getRecentFiles();
  const exact = list.find((item) => !item.path && item.name === fileName);
  if (exact) return exact;
  const normalized = stripVooExt(fileName);
  if (!normalized) return null;
  return list.find((item) => !item.path && stripVooExt(item.name) === normalized) || null;
}

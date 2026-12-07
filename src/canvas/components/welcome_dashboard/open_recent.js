import { useDesignStore } from "../../../store/design_store.js";
import { openVooProject } from "../../store/open-project.js";
import { loadDraftByName, loadDraftBytes } from "../../store/draft_store.js";
import { getRecentFiles } from "../../store/recent_files.js";
import { workspaceStorage } from "../../../services/workspace_storage.js";

export const OPEN_FAILED_KEY = "welcome.recent.openFailed";
export const DRAFT_MISSING_KEY = "welcome.recent.draftMissing";

const toFile = (bytes, name) => new File([bytes], name, { type: "application/octet-stream" });

/** Turns anything thrown or returned into a short, user-readable reason. */
function reasonOf(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value.message || value.error || value.reason || "";
}

async function openFile(file, name) {
  const store = useDesignStore.getState();
  const res = await openVooProject({ store, fileOrPath: file });
  if (res?.success) store.setFileName?.(name);
  return res;
}

/** Prefer a newer autosave even when workspace and recent-file IDs differ. */
export async function readAppProject(item) {
  const name = item.name || "Untitled.voo";
  const stripExt = (s) => String(s || "").trim().replace(/\.voo$/i, "").toLowerCase();
  const recent =
    getRecentFiles().find((entry) => !entry.path && entry.name === name) ||
    getRecentFiles().find((entry) => !entry.path && stripExt(entry.name) === stripExt(name));
  const primaryId = recent?.id ?? item.id;
  let draft = await loadDraftBytes(primaryId);
  if (!draft && item.id && item.id !== primaryId) {
    draft = await loadDraftBytes(item.id);
  }
  if (!draft) {
    draft = await loadDraftByName(name);
  }
  // Recent timestamps include opens; compare against the workspace file's timestamp.
  const modifiedAt = item.updatedAt ?? 0;
  if (draft?.savedAt && draft.savedAt >= modifiedAt) {
    return draft.bytes;
  }
  if (item.id) {
    try {
      const bytes = await workspaceStorage.readFileBytes(item.id);
      if (bytes?.byteLength) return bytes;
    } catch (err) {
      console.warn("[VOO] Recent item is not in the workspace, trying its draft copy:", err);
    }
  }
  return draft?.bytes ?? null;
}

/**
 * Opens a recent item without ever falling back to the file picker.
 * Resolves { ok: true } on success, otherwise { ok: false, key, reason } where
 * `key` is the i18n key of the message the user must see.
 */
export async function openRecentItem(item) {
  try {
    const res = item?.path
      ? await openVooProject({ store: useDesignStore.getState(), fileOrPath: item.path })
      : await readAppProject(item || {}).then(bytes => {
        const name = item?.name || "Untitled.voo";
        return bytes ? openFile(toFile(bytes, name), name) : { missing: true };
      });
    if (res?.missing) return { ok: false, key: DRAFT_MISSING_KEY, reason: "" };
    if (res?.success) return { ok: true };
    return { ok: false, key: OPEN_FAILED_KEY, reason: reasonOf(res) };
  } catch (err) {
    console.error("[VOO] Failed to open recent item:", err);
    return { ok: false, key: OPEN_FAILED_KEY, reason: reasonOf(err) };
  }
}

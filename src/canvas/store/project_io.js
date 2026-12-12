/**
 * Moving a picture-editor document between the canvas and local `.voo` files.
 *
 * A `.voo` file is one editor node the way a PSD is one document: the editor
 * document (layers, regions, transforms) plus the image bytes every layer
 * references, embedded as data URLs so the file is self-contained. These
 * helpers build and hydrate that shape on the canvas side; the actual disk
 * I/O and dialogs live in the Electron main process behind `window.vooElectron`.
 *
 * The format envelope is shared with the main process — electron/voo_format.js
 * is pure JS with no electron imports, so both ends validate the same shape.
 */

import { getImageDataUrl, putImage } from "./db.js";
import { confirmSaveLosses } from "./save_loss_confirm.js";
import { mergeBlobsAsUrls } from "./image_cache.js";
import { isBitmapSourceName, pickProjectSource } from "./pick-project-source.js";
import { dataUrlToBlob } from "../../shared/db_wire.js";
import { useDesignStore } from "../../store/design_store.js";
import { addRecentFile } from "./recent_files.js";
import { announceImportWarnings, isSvgFileName, svgBytesToVooFile } from "./svg_document_io.js";
import { buildFigContainer } from "../figma/voo-to-fig.js";
import { serializeFigArchive } from "../figma/fig-file.js";
import { createFigmaExportTemplate } from "../figma/figma-schema.js";
import { collectFigmaImageAssets } from "../figma/figma-image-assets.js";
import {
  SAVE_FORMATS,
  formatSaveLosses,
  isPenFileName,
  isPsdFileName,
  replaceDocumentExtension,
  saveFormatOf,
} from "./save_formats.js";
import { penBytesToVooFile } from "../pen/pen_import_client.js";
import { serializePenDocument } from "../pen/voo_to_pen.js";
import { renderEngineSvg } from "../components/editor_hooks/export_editor_image.js";
import { documentToSvg } from "../editor/editor_svg.js";
import { workspaceStorage } from "../../services/workspace_storage.js";
import { t } from "../../shared/i18n.js";
import { decodeVooBinary, encodeVooBinary, isVooBinary } from "./voo_binary.js";
import {
  buildSnapshotZip,
  extractSnapshotZip,
  isPptxPackage,
  isSnapshotZipName,
  isZipBytes,
} from "./snapshot_io.js";
import { importFigFile } from "../figma/figma_import_client.js";
import {
  VOO_FILE_FORMAT,
  VOO_FILE_VERSION,
  VOO_SUPPORTED_VERSIONS,
  imageIdsOfDocument,
  isValidVooFile,
  normalizeVooFile,
} from "../../../electron/voo_format.js";
import { flushEditorPendingWrites } from "../components/editor_hooks/editor-autosave.js";

/** Outcomes of the save-conflict prompt when the file changed on disk. */
export const SAVE_CONFLICT_CHOICE = Object.freeze({
  OVERWRITE: "overwrite",
  COPY: "copy",
  CANCEL: "cancel",
});

/**
 * Fingerprint of file bytes. Content-based, so it works for every host
 * (Electron path, File System Access handle, workspace storage) without a
 * stat API; the length is included so truncation is visible too.
 */
export async function bytesFingerprint(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (globalThis.crypto?.subtle) {
    const digest = new Uint8Array(
      await globalThis.crypto.subtle.digest("SHA-256", data),
    );
    const hex = [...digest]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    return `sha256:${hex}:${data.length}`;
  }
  // Deterministic fallback for hosts without SubtleCrypto.
  let hash = 0x811c9dc5;
  for (let index = 0; index < data.length; index++) {
    hash ^= data[index];
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a:${(hash >>> 0).toString(16)}:${data.length}`;
}

/** Current on-disk fingerprint, or null when the file cannot be read. */
async function readFileFingerprint(targetPath, handle = null) {
  try {
    if (handle && typeof handle.getFile === "function") {
      const file = await handle.getFile();
      return await bytesFingerprint(new Uint8Array(await file.arrayBuffer()));
    }
    if (typeof window !== "undefined" && window.electronAPI?.readFileBytes) {
      const bytes = await window.electronAPI.readFileBytes(targetPath);
      return bytes == null ? null : await bytesFingerprint(bytes);
    }
    const bytes = await workspaceStorage.readFileBytes(targetPath);
    return bytes == null ? null : await bytesFingerprint(bytes);
  } catch {
    // Missing/unreadable file: keep the old write behaviour instead of blocking.
    return null;
  }
}

/** Cheap mtime+size stamp, or null when the host cannot stat the file. */
async function readFileStamp(targetPath, handle = null) {
  try {
    if (handle && typeof handle.getFile === "function") {
      const file = await handle.getFile();
      return `${file.lastModified}:${file.size}`;
    }
    if (
      targetPath &&
      typeof window !== "undefined" &&
      window.electronAPI?.statFile
    ) {
      const stat = await window.electronAPI.statFile(targetPath);
      if (stat) return `${stat.mtimeMs}:${stat.size}`;
    }
  } catch {
    // No stat support or the file vanished: callers fall back to hashing.
  }
  return null;
}

/**
 * Compares the file on disk with what was loaded. mtime+size is only a
 * pre-check: an unchanged stamp skips the expensive hash, a changed one still
 * hashes so a touch is not reported as a conflict.
 */
async function detectDiskChange({ targetPath, handle, fingerprint, stamp }) {
  const diskStamp = await readFileStamp(targetPath, handle);
  if (stamp && diskStamp && diskStamp === stamp) {
    return { changed: false, fingerprint, stamp: diskStamp };
  }
  const diskFingerprint = await readFileFingerprint(targetPath, handle);
  return {
    changed: Boolean(
      diskFingerprint && fingerprint && diskFingerprint !== fingerprint,
    ),
    fingerprint: diskFingerprint,
    stamp: diskStamp,
  };
}

/** Temp paths with a write in progress in this process; never cleaned up. */
const activeSaveTempPaths = new Set();

/**
 * Writes through a temp file and re-checks the target before renaming it into
 * place, so a change that lands during our write is not silently replaced.
 */
async function writeWithRecheck({
  targetPath,
  fileBytes,
  expectedFingerprint,
  expectedStamp,
  handle,
  conflictResolver,
}) {
  const api = window.electronAPI;
  if (!api.renameFile || !api.deleteFile) {
    await api.writeFileBytes(targetPath, fileBytes);
    return { targetPath, conflictCopy: false };
  }
  const tempPath = `${targetPath}.${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`;
  activeSaveTempPaths.add(tempPath);
  try {
    await api.writeFileBytes(tempPath, fileBytes);
    const recheckStamp = await readFileStamp(targetPath, handle);
    let recheckFingerprint = expectedFingerprint;
    if (!recheckStamp || !expectedStamp || recheckStamp !== expectedStamp) {
      recheckFingerprint = await readFileFingerprint(targetPath, handle);
    }
    if (
      recheckFingerprint &&
      expectedFingerprint &&
      recheckFingerprint !== expectedFingerprint
    ) {
      const choice = await conflictResolver({
        fileName: targetPath.split(/[/\\]/).pop(),
        filePath: targetPath,
        duringWrite: true,
      });
      if (choice === SAVE_CONFLICT_CHOICE.COPY) {
        const copyPath = await uniqueConflictedCopyPath(
          targetPath,
          fileExistsAt,
        );
        await api.renameFile(tempPath, copyPath);
        return { targetPath: copyPath, conflictCopy: true };
      }
      if (choice !== SAVE_CONFLICT_CHOICE.OVERWRITE) {
        await api.deleteFile(tempPath);
        return { canceled: true, conflict: true };
      }
    }
    await api.renameFile(tempPath, targetPath);
    return { targetPath, conflictCopy: false };
  } catch (error) {
    try {
      await api.deleteFile(tempPath);
    } catch {
      // Best effort cleanup; the original error is the useful one.
    }
    throw error;
  } finally {
    activeSaveTempPaths.delete(tempPath);
  }
}

/** Temp saves older than this are orphans from a process that died mid-save. */
export const STALE_SAVE_TEMP_MS = 60 * 60 * 1000;

/**
 * Removes temp files left beside `targetPath` by a killed save. Only files
 * named `<target>.<timestamp>-<random>.tmp` are considered; in-flight writes
 * and files younger than `olderThanMs` are kept. Best effort: never throws.
 */
export async function cleanupStaleSaveTemps({
  targetPath,
  now = Date.now(),
  olderThanMs = STALE_SAVE_TEMP_MS,
  active = activeSaveTempPaths,
  listDir = (dir) => window.electronAPI.readdir(dir),
  statFile = (path) => window.electronAPI.statFile(path),
  deleteFile = (path) => window.electronAPI.deleteFile(path),
} = {}) {
  if (!targetPath) return [];
  const slash = Math.max(
    targetPath.lastIndexOf("/"),
    targetPath.lastIndexOf("\\"),
  );
  const dirPrefix = slash >= 0 ? targetPath.slice(0, slash + 1) : "";
  const baseName = targetPath.slice(slash + 1);
  let entries;
  try {
    entries = await listDir(slash >= 0 ? targetPath.slice(0, slash) : ".");
  } catch {
    return [];
  }
  const removed = [];
  for (const name of entries ?? []) {
    if (typeof name !== "string") continue;
    if (!name.startsWith(`${baseName}.`) || !name.endsWith(".tmp")) continue;
    const fullPath = dirPrefix + name;
    if (active.has(fullPath)) continue;
    let stat = null;
    try {
      stat = await statFile(fullPath);
    } catch {
      continue;
    }
    if (!stat || now - Number(stat.mtimeMs || 0) < olderThanMs) continue;
    try {
      await deleteFile(fullPath);
      removed.push(fullPath);
    } catch {
      // Another process may own it; leaving it is safer than failing the open.
    }
  }
  return removed;
}

/** Filesystems cap one name at ~255 bytes; keep room for the marker and suffix. */
const MAX_CONFLICT_COPY_BASENAME_BYTES = 240;
const nameEncoder = new TextEncoder();

function utf8Length(value) {
  return nameEncoder.encode(value).length;
}

function truncateToUtf8Bytes(value, maxBytes) {
  if (utf8Length(value) <= maxBytes) return value;
  let used = 0;
  let shortened = "";
  for (const char of value) {
    const size = nameEncoder.encode(char).length;
    if (used + size > maxBytes) break;
    used += size;
    shortened += char;
  }
  return shortened;
}

/**
 * Name for the user's version when the original must not be overwritten.
 * `attempt` adds a " (2)", " (3)"… suffix and the stem is shortened so the
 * whole basename stays inside the filesystem's byte budget.
 */
/** How often an open document checks whether its file changed on disk. */
export const DISK_CHANGE_POLL_MS = 3000;

/** Directory watch for the open document, when the host supports one. */
function watchDocumentFile({ filePath, onChange }) {
  if (
    !filePath ||
    typeof window === "undefined" ||
    !window.electronAPI?.watchFile
  ) {
    return null;
  }
  return window.electronAPI.watchFile(filePath, onChange);
}

/**
 * Polls the source file of the open document. A change is only reported when
 * the content fingerprint differs from the one the document was loaded from;
 * mtime+size is a cheap pre-check, and a save that finishes during the read
 * wins over the stale observation.
 */
export function createDiskChangeWatcher({
  getState = () => useDesignStore.getState(),
  onExternalChange = async () => {},
  intervalMs = DISK_CHANGE_POLL_MS,
  setInterval: schedule = setInterval,
  clearInterval: cancel = clearInterval,
  watch = watchDocumentFile,
  readStamp = readFileStamp,
  readFingerprint = readFileFingerprint,
} = {}) {
  let timer = null;
  let unwatch = null;
  let checking = false;
  let stopped = false;
  let lastReported = null;

  async function check() {
    if (checking || stopped) return null;
    const before = getState();
    if ((!before?.filePath && !before?.fileHandle) || !before.fileFingerprint) {
      return null;
    }
    // Our own save is staging/renaming right now: do not read it as external.
    if (
      before.filePath &&
      [...activeSaveTempPaths].some((temp) =>
        temp.startsWith(`${before.filePath}.`),
      )
    ) {
      return null;
    }
    checking = true;
    try {
      const stamp = await readStamp(before.filePath, before.fileHandle);
      if (stamp && before.fileStamp && stamp === before.fileStamp) return null;
      const fingerprint = await readFingerprint(
        before.filePath,
        before.fileHandle,
      );
      if (!fingerprint) return null;
      const current = getState();
      // Our own save may have completed while the file was being read.
      if (current.fileFingerprint !== before.fileFingerprint) return null;
      if (fingerprint === current.fileFingerprint) return null;
      if (fingerprint === lastReported) return null;
      lastReported = fingerprint;
      await onExternalChange({
        filePath: current.filePath,
        fileHandle: current.fileHandle,
        fingerprint,
        stamp,
      });
      return { fingerprint, stamp };
    } finally {
      checking = false;
    }
  }

  return {
    check,
    start() {
      if (timer !== null || unwatch || stopped) return;
      const state = getState();
      if (state?.filePath || state?.fileHandle) {
        try {
          const watched = watch({
            filePath: state.filePath,
            fileHandle: state.fileHandle,
            onChange: () => {
              void check();
            },
          });
          if (typeof watched === "function") unwatch = watched;
        } catch {
          // No watch support: fall back to the poll below.
        }
      }
      if (unwatch) return;
      timer = schedule(() => {
        void check();
      }, intervalMs);
    },
    stop() {
      stopped = true;
      if (timer !== null) cancel(timer);
      timer = null;
      if (unwatch) unwatch();
      unwatch = null;
    },
  };
}

/** Default reload prompt for a file that changed while it was open. */
async function defaultDiskChangePrompt({ fileName }) {
  if (typeof window !== "undefined" && typeof window.confirm === "function") {
    return window.confirm(t("diskChange.reload", { name: fileName }))
      ? "reload"
      : "keep";
  }
  return "keep";
}

/**
 * Asks what to do with a changed file, reloads it from disk when requested and
 * drops the previous tab so the unsaved edits are really gone.
 */
export async function reloadDocumentFromDisk({
  store = useDesignStore.getState(),
  open = openVooProject,
  prompt = defaultDiskChangePrompt,
} = {}) {
  const filePath = store?.filePath ?? null;
  const fileHandle = store?.fileHandle ?? null;
  if (!filePath && !fileHandle) return { reloaded: false, reason: "no-source" };
  const choice = await prompt({
    fileName: store.fileName || "Untitled.voo",
    filePath,
  });
  if (choice !== "reload") return { reloaded: false, choice: choice ?? "keep" };

  const bytes = fileHandle?.getFile
    ? new Uint8Array(await (await fileHandle.getFile()).arrayBuffer())
    : await window.electronAPI.readFileBytes(filePath);
  const previousId = store.activeDocumentId ?? null;
  const result = await open({
    store,
    pickedSource: {
      bytes,
      name: store.fileName || "Untitled.voo",
      path: filePath,
      handle: fileHandle,
    },
  });
  // Reload means losing the local edits, not keeping them in a second tab.
  if (previousId && store.closeDocument) {
    store.closeDocument(previousId, () => true);
  }
  return { reloaded: true, result };
}

export function conflictedCopyPath(targetPath, now = new Date(), attempt = 1) {
  const slash = Math.max(
    targetPath.lastIndexOf("/"),
    targetPath.lastIndexOf("\\"),
  );
  const dirPrefix = slash >= 0 ? targetPath.slice(0, slash + 1) : "";
  const dot = targetPath.lastIndexOf(".");
  const hasExtension = dot > slash;
  const base = hasExtension ? targetPath.slice(slash + 1, dot) : targetPath.slice(slash + 1);
  const extension = hasExtension ? targetPath.slice(dot) : "";
  const stamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 23);
  const marker = ` (conflicted copy ${stamp})`;
  const suffix = attempt > 1 ? ` (${attempt})` : "";
  const fixed = marker + suffix + extension;
  const stem = truncateToUtf8Bytes(
    base,
    Math.max(1, MAX_CONFLICT_COPY_BASENAME_BYTES - utf8Length(fixed)),
  );
  return `${dirPrefix}${stem}${marker}${suffix}${extension}`;
}

/** First free conflicted-copy name; existing copies are never overwritten. */
export async function uniqueConflictedCopyPath(
  targetPath,
  exists = async () => false,
  { now = new Date(), maxAttempts = 50 } = {},
) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const candidate = conflictedCopyPath(targetPath, now, attempt);
    let taken = false;
    try {
      taken = await exists(candidate);
    } catch {
      taken = false;
    }
    if (!taken) return candidate;
  }
  throw new Error("conflicted-copy-name-exhausted");
}

/** Whether a file already exists at this path (unknown API => assume free). */
async function fileExistsAt(targetPath) {
  try {
    if (typeof window !== "undefined" && window.electronAPI?.statFile) {
      return Boolean(await window.electronAPI.statFile(targetPath));
    }
    if (typeof window !== "undefined" && window.electronAPI?.readFileBytes) {
      await window.electronAPI.readFileBytes(targetPath);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/** Default three-way prompt: native dialog on desktop, confirmations in a browser. */
async function defaultSaveConflictPrompt({ fileName, filePath }) {
  if (typeof window !== "undefined" && window.electronAPI?.confirmSaveConflict) {
    const choice = await window.electronAPI.confirmSaveConflict({
      fileName,
      filePath,
    });
    if (choice === SAVE_CONFLICT_CHOICE.OVERWRITE) return choice;
    if (choice === SAVE_CONFLICT_CHOICE.COPY) return choice;
    return SAVE_CONFLICT_CHOICE.CANCEL;
  }
  if (typeof window !== "undefined" && typeof window.confirm === "function") {
    if (window.confirm(t("save.conflict.overwrite", { name: fileName }))) {
      return SAVE_CONFLICT_CHOICE.OVERWRITE;
    }
    if (window.confirm(t("save.conflict.copy", { name: fileName }))) {
      return SAVE_CONFLICT_CHOICE.COPY;
    }
  }
  return SAVE_CONFLICT_CHOICE.CANCEL;
}

export async function readRequiredAsset(id, store = null) {
  // Check memory store first
  const memoryImage =
    store?.images?.[id] ?? useDesignStore.getState?.()?.images?.[id];
  if (typeof memoryImage === "string" && memoryImage.startsWith("data:")) {
    return memoryImage;
  }
  let url;
  try {
    url = await getImageDataUrl(id);
  } catch (cause) {
    if (typeof memoryImage === "string" && memoryImage.startsWith("data:")) {
      return memoryImage;
    }
    const error = new Error(`asset-unavailable:${id}`, { cause });
    error.code = "asset-unavailable";
    throw error;
  }
  if (typeof url !== "string" || !url.startsWith("data:")) {
    if (typeof memoryImage === "string" && memoryImage.startsWith("data:")) {
      return memoryImage;
    }
    const error = new Error(`asset-unavailable:${id}`);
    error.code = "asset-unavailable";
    throw error;
  }
  return url;
}

/**
 * The asset bytes a document references, as data URLs.
 *
 * Every document stores only its asset identifiers; the pixels / media live in
 * IndexedDB. This resolves each id the document mentions so the `.voo` file carries
 * everything it needs to be reopened elsewhere.
 */
export async function collectDocumentAssets(document, kind = "design", store = null) {
  const ids = imageIdsOfDocument(document, kind);
  const assets = {};
  for (const id of ids) {
    try {
      assets[id] = await readRequiredAsset(id, store);
    } catch (err) {
      console.warn(`[VOO] Asset ${id} missing or unreadable during package:`, err);
    }
  }
  return assets;
}

/** Backward-compatible alias for collectDocumentAssets. */
export async function collectDocumentImages(document, kind = "design", store = null) {
  return collectDocumentAssets(document, kind, store);
}

/**
 * Builds a `.voo` file object from an editor document and its assets.
 * When kind is provided (or version === 2), constructs a v2 multi-document envelope.
 * Otherwise defaults to v1 envelope for backward compatibility.
 */
export async function buildVooFile({
  document,
  kind = null,
  preview = null,
  version = null,
  store = null,
}) {
  const effectiveKind = kind ?? document?.kind ?? null;
  const effectiveVersion = version ?? (effectiveKind ? 2 : 1);

  if (effectiveVersion === 1) {
    const images = await collectDocumentAssets(document, "design", store);
    return {
      format: VOO_FILE_FORMAT,
      version: 1,
      document,
      images,
      assets: images,
      ...(preview ? { preview } : {}),
    };
  }

  const assetsKind = effectiveKind ?? "design";
  const assets = await collectDocumentAssets(document, assetsKind, store);
  return {
    format: VOO_FILE_FORMAT,
    version: VOO_FILE_VERSION,
    kind: assetsKind,
    document,
    assets,
    images: assets,
    ...(preview ? { preview } : {}),
  };
}

/**
 * Stores every asset a `.voo` file carries into IndexedDB, so opening the
 * document's editor can resolve the identifiers it references. Every kind
 * stores its assets the same way; only the Design editor can open them now.
 */
export async function hydrateVooImages(vooFile, publication) {
  const files = Array.isArray(vooFile) ? vooFile : [vooFile];
  for (const file of files) {
    const assets = {
      ...(file?.images ?? {}),
      ...(file?.assets ?? {}),
    };
    for (const id of imageIdsOfDocument(file?.document, file?.kind)) {
      if (!Object.hasOwn(assets, id)) {
        console.warn(`[VOO] Warning: asset ${id} not found in .voo package`);
      }
    }
  }
  const assetsById = new Map();
  for (const file of files) {
    const allAssets = {
      ...(file?.images ?? {}),
      ...(file?.assets ?? {}),
    };
    for (const [id, dataUrl] of Object.entries(allAssets)) {
      if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) {
        continue;
      }
      if (assetsById.has(id) && assetsById.get(id) !== dataUrl) {
        continue;
      }
      assetsById.set(id, dataUrl);
    }
  }
  const entries = [...assetsById];
  for (const [id, dataUrl] of entries) {
    useDesignStore.getState().putImageState?.(id, dataUrl);
  }
  if (entries.length === 0) return async () => {};
  const { deleteImages, getImageBlobMap } = await import("./db.js");
  const previous = await getImageBlobMap(entries.map(([id]) => id));
  const attempted = [];
  const restore = async () => {
    const added = attempted.filter((id) => !previous.has(id));
    const rollbackErrors = [];
    try {
      if (added.length) await deleteImages(added);
    } catch (rollbackError) {
      rollbackErrors.push(rollbackError);
    }
    for (const id of attempted.filter((item) => previous.has(item))) {
      try {
        await putImage(id, previous.get(id), publication);
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
    if (rollbackErrors.length) {
      throw new AggregateError(rollbackErrors, "asset-import-rollback-failed");
    }
  };
  try {
    for (const [id, dataUrl] of entries) {
      // A rejected IPC acknowledgement may still represent a committed write.
      attempted.push(id);
      await putImage(id, dataUrlToBlob(dataUrl), publication);
    }
  } catch (error) {
    try {
      await restore();
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        "asset-import-rollback-failed",
      );
    }
    throw error;
  }
  return restore;
}

export const hydrateVooAssets = hydrateVooImages;

/**
 * The main picture a design `.voo` document opens as: its first image node.
 * Returns null for a document with no image at all.
 */
export function vooMainImageId(document) {
  return (
    document?.nodes?.find((node) => node.kind === "image" && node.imageId)
      ?.imageId ?? null
  );
}

/**
 * Saves the entire VOO Design project as a .voo file to the user's computer (Photoshop-like).
 * In Electron: uses dialog:saveFile / fs:writeFile, remembering filePath.
 * In Web: uses showSaveFilePicker if available (writing to FileSystemFileHandle), or falls back to file download.
 */
/**
 * Asks before a save that would drop content. Returns false when the user
 * declines, so the document stays as it is instead of losing content silently.
 */


/** Encodes the document in the format its file name asks for. */
async function encodeForFormat(format, { vooFile, engine, sceneDoc, figSource, pageName, fileName }) {
  if (format === "svg") {
    return new TextEncoder().encode(engine ? renderEngineSvg(engine) : documentToSvg(sceneDoc));
  }
  if (format === "psd") {
    if (!engine) throw new Error("psd-save-needs-live-engine");
    return new Uint8Array(await engine.exportPsd());
  }
  if (format === "fig") {
    const template = await createFigmaExportTemplate(figSource, sceneDoc);
    const imageAssets = await collectFigmaImageAssets(sceneDoc, readRequiredAsset, { onMissing: "throw" });
    const container = buildFigContainer(sceneDoc, template, { pageName, imageAssets });
    return serializeFigArchive(container, { name: fileName, images: imageAssets });
  }
  if (format === "pen") {
    const images = vooFile?.images ?? {};
    return serializePenDocument(sceneDoc, {
      imageUrl: (id) => images[id] ?? null,
    });
  }
  return encodeVooBinary(vooFile);
}


/**
 * Builds the v2 `.voo` envelope for the current project (all pages, preview)
 * without saving it. Shared by Save and by the snapshot exporter.
 */
export async function buildProjectVooFile({
  store = useDesignStore.getState(),
  enginesRef = null,
  snapshotsRef = null,
  withPreview = true,
} = {}) {
  const nodes = store.nodes || [];
  const focusedId = store.editingNodeId;

  // Flush pending writes on all live engines
  if (enginesRef?.current) {
    for (const node of nodes) {
      const live = enginesRef.current.get(node.id)?.engine;
      if (live) {
        await flushEditorPendingWrites(live, { commitSelection: true }).catch(() => {});
        await live.prepareFrame?.(live.getPlaybackState?.().time ?? 0).catch(() => {});
      }
    }
  }

  // Get preview from focused engine or first available engine
  let primaryPreview = null;
  const focusedEngine =
    enginesRef?.current?.get(focusedId)?.engine ||
    enginesRef?.current?.values()?.next()?.value?.engine;
  if (withPreview && focusedEngine) {
    try {
      primaryPreview =
        (await focusedEngine.exportFullResPng?.()) ?? focusedEngine.exportPng();
    } catch (e) {
      console.warn("[VOO] Failed to generate preview PNG for .voo", e);
    }
  }

  const pages = nodes.map((node) => {
    const entry = enginesRef?.current?.get(node.id);
    let sceneDoc;
    // Readiness belongs to the registry entry, not the engine instance.
    if (entry?.ready && entry.engine) {
      sceneDoc = entry.engine.serialise();
    } else if (snapshotsRef?.current?.get(node.id)?.doc) {
      sceneDoc = snapshotsRef.current.get(node.id).doc;
    } else {
      sceneDoc = node.data?.editorDoc ?? node.data?.sceneDoc ?? {};
    }
    return {
      id: node.id,
      label: node.data?.label || "Page",
      canvasType: node.data?.canvasType || "design",
      sceneDoc,
      layout: store.editorArtboardLayouts?.[node.id] || null,
      // Presentation metadata must survive save/load or decks reopen as
      // ordinary pages. Plain pages carry neither key.
      ...(node.data?.presentationOwnerId
        ? { presentationOwnerId: node.data.presentationOwnerId }
        : {}),
      ...(node.data?.presentation ? { presentation: node.data.presentation } : {}),
      ...(node.data?.presentationNotes
        ? { presentationNotes: node.data.presentationNotes }
        : {}),
    };
  });

  const primaryPage = pages.find((p) => p.id === focusedId) || pages[0] || null;
  const primaryDoc = primaryPage?.sceneDoc || {
    version: 1,
    width: 1200,
    height: 800,
    nodes: [],
  };

  const compositeDocument = {
    ...primaryDoc,
    pages,
    canvasBackgroundColor: store.canvasBackgroundColor,
    editorArtboardLayouts: store.editorArtboardLayouts || {},
    editorCamera: store.editorCamera || { panX: 0, panY: 0, zoom: 1 },
    editingNodeId: focusedId,
    storyboard: store.storyboardBoard ?? null,
  };

  const vooFile = await buildVooFile({
    document: compositeDocument,
    preview: primaryPreview,
    kind: "design",
    version: 2,
    store,
  });

  return {
    vooFile,
    pages,
    primaryDoc,
    primaryPage,
    focusedEngine,
    primaryPreview,
    compositeDocument,
  };
}

/**
 * Writes the current project as a portable snapshot `.zip` (document + manifest
 * + preview). Electron uses the save dialog; the browser falls back to a
 * download. Opening a snapshot works through the normal Open flow.
 */
export async function exportSnapshotPackage({
  store = useDesignStore.getState(),
  enginesRef = null,
  snapshotsRef = null,
} = {}) {
  const { vooFile, primaryPreview } = await buildProjectVooFile({
    store,
    enginesRef,
    snapshotsRef,
  });
  const name = String(store.fileName || "Untitled").replace(/\.voo$/i, "") || "Untitled";
  const bytes = buildSnapshotZip({
    vooFile,
    name,
    preview: primaryPreview,
    appVersion: window.electronAPI?.appVersion ?? null,
  });
  const fileName = `${name}.zip`;
  if (window.electronAPI?.saveFileDialog && window.electronAPI?.writeFileBytes) {
    const targetPath = await window.electronAPI.saveFileDialog({
      defaultPath: fileName,
      filters: [{ name: "VOO Snapshot", extensions: ["zip"] }],
    });
    if (!targetPath) return { canceled: true };
    await window.electronAPI.writeFileBytes(targetPath, bytes);
    return { success: true, filePath: targetPath, fileName: targetPath.split(/[/\\]/).pop() };
  }
  const blob = new Blob([bytes], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { success: true, fileName };
}

async function retireSavedDrafts(store, pages) {
  try {
    await store?.retireSavedEditorDrafts?.(pages);
  } catch (error) {
    console.warn("[VOO] Could not retire saved crash drafts:", error);
  }
}

export async function saveVooProject({
  store = useDesignStore.getState(),
  enginesRef = null,
  snapshotsRef = null,
  saveAs = false,
  formatOverride = null,
  pageTitle = null,
  conflictResolver = defaultSaveConflictPrompt,
} = {}) {
  const { vooFile, pages, primaryDoc, primaryPage, focusedEngine, primaryPreview } =
    await buildProjectVooFile({ store, enginesRef, snapshotsRef });

  const format = formatOverride ?? saveFormatOf(store.fileName);
  if (!SAVE_FORMATS[format]) throw new Error("unsupported-save-format");
  // For a high-depth source the actual encoded result determines whether
  // Save will lower its precision. Keep these bytes through the existing dialog.
  const precisionPsd = format === "psd" && primaryDoc.psdDepth > 8
    ? await encodeForFormat(format, { engine: focusedEngine }) : null;
  const losses = formatSaveLosses(format, {
    pageCount: pages.length, sceneDoc: primaryDoc, psdOutputDepth: precisionPsd?.[23],
  });
  if (losses.length > 0 && !(await confirmSaveLosses(losses, { translate: (key, params) => t(key, params) }))) return { canceled: true };
  const rawSuggestedName =
    store.fileName ||
    (pageTitle
      ? `${pageTitle()}.voo`
      : `${primaryPage?.label || "Untitled"}.voo`);
  const finalSuggestedName = replaceDocumentExtension(rawSuggestedName, SAVE_FORMATS[format].extension);
  const fileBytes = precisionPsd ?? await encodeForFormat(format, {
    vooFile,
    engine: focusedEngine,
    sceneDoc: primaryDoc,
    figSource: store.figSource,
    pageName: primaryPage?.label,
    fileName: finalSuggestedName,
  });
  const preserveWorkingDocument = formatOverride !== null;

  // 1. Electron Desktop
  if (window.electronAPI?.saveFileDialog && window.electronAPI?.writeFileBytes) {
    let targetPath = store.filePath;
    let pickedNewTarget = false;
    if (saveAs || preserveWorkingDocument || !targetPath) {
      const defaultPath = await resolveWorkspaceDefaultSavePath(finalSuggestedName);
      targetPath = await window.electronAPI.saveFileDialog({
        defaultPath,
        filters: [SAVE_FORMATS[format].electronFilter],
      });
      if (!targetPath) return { canceled: true };
      pickedNewTarget = true;
    }

    // Another window may have written the file since it was opened. Never
    // replace that version without an explicit choice.
    let conflictCopy = false;
    let expectedFingerprint = store.fileFingerprint;
    let expectedStamp = store.fileStamp;
    if (
      !pickedNewTarget &&
      !preserveWorkingDocument &&
      targetPath &&
      store.fileFingerprint
    ) {
      const disk = await detectDiskChange({
        targetPath,
        handle: store.fileHandle,
        fingerprint: store.fileFingerprint,
        stamp: store.fileStamp,
      });
      expectedFingerprint = disk.fingerprint ?? expectedFingerprint;
      expectedStamp = disk.stamp ?? expectedStamp;
      if (disk.changed) {
        const choice = await conflictResolver({
          fileName: targetPath.split(/[/\\]/).pop(),
          filePath: targetPath,
        });
        if (choice === SAVE_CONFLICT_CHOICE.COPY) {
          conflictCopy = true;
          targetPath = await uniqueConflictedCopyPath(targetPath, fileExistsAt);
        } else if (choice !== SAVE_CONFLICT_CHOICE.OVERWRITE) {
          return { canceled: true, conflict: true };
        }
      }
    }

    if (conflictCopy) {
      // A fresh path cannot be overwritten by another window.
      await window.electronAPI.writeFileBytes(targetPath, fileBytes);
    } else {
      const written = await writeWithRecheck({
        targetPath,
        fileBytes,
        expectedFingerprint,
        expectedStamp,
        handle: store.fileHandle,
        conflictResolver,
      });
      if (written.canceled) return written;
      targetPath = written.targetPath;
      conflictCopy = written.conflictCopy;
    }
    const fileName = targetPath.split(/[/\\]/).pop();
    if (!preserveWorkingDocument) {
      store.setFilePath?.(targetPath);
      store.setFileName?.(fileName);
      store.setIsDirty?.(false);
      store.setFileFingerprint?.(await bytesFingerprint(fileBytes));
      store.setFileStamp?.(await readFileStamp(targetPath, store.fileHandle));
      await retireSavedDrafts(store, pages);
    }

    if (!preserveWorkingDocument && enginesRef?.current) {
      for (const entry of enginesRef.current.values()) {
        entry?.engine?.markApplied?.();
      }
    }
    addRecentFile({ name: fileName, path: targetPath, preview: primaryPreview });
    return {
      success: true,
      filePath: targetPath,
      fileName,
      ...(conflictCopy ? { conflictCopy: true } : {}),
    };
  }

  // 2. Modern Web Browser (File System Access API)
  if (
    typeof window !== "undefined" &&
    typeof window.showSaveFilePicker === "function"
  ) {
    let handle = store.fileHandle;
    let pickedNewHandle = false;
    if (saveAs || preserveWorkingDocument || !handle) {
      try {
        const pickerOptions = {
          suggestedName: finalSuggestedName,
          types: [SAVE_FORMATS[format].pickerType],
        };
        const driver =
          typeof workspaceStorage?.getDriver === "function"
            ? workspaceStorage.getDriver()
            : null;
        if (driver?.dirHandle) {
          pickerOptions.startIn = driver.dirHandle;
        }
        handle = await window.showSaveFilePicker(pickerOptions);
        pickedNewHandle = true;
      } catch (err) {
        if (err.name === "AbortError") return { canceled: true };
        console.warn(
          "[VOO] showSaveFilePicker failed, falling back to download:",
          err,
        );
      }
    }
    if (handle) {
      let targetHandle = handle;
      let conflictCopy = false;
      if (!pickedNewHandle && !preserveWorkingDocument && store.fileFingerprint) {
        const disk = await detectDiskChange({
          targetPath: null,
          handle,
          fingerprint: store.fileFingerprint,
          stamp: store.fileStamp,
        });
        if (disk.changed) {
          const choice = await conflictResolver({
            fileName: handle.name,
            filePath: null,
          });
          if (choice === SAVE_CONFLICT_CHOICE.COPY) {
            const dirHandle =
              typeof workspaceStorage?.getDriver === "function"
                ? workspaceStorage.getDriver()?.dirHandle
                : null;
            const copyExists = dirHandle?.getFileHandle
              ? async (candidate) => {
                  try {
                    await dirHandle.getFileHandle(
                      candidate.split(/[/\\]/).pop(),
                    );
                    return true;
                  } catch {
                    return false;
                  }
                }
              : async () => false;
            const copyName = (
              await uniqueConflictedCopyPath(handle.name, copyExists)
            )
              .split(/[/\\]/)
              .pop();
            targetHandle = await window.showSaveFilePicker({
              suggestedName: copyName,
              types: [SAVE_FORMATS[format].pickerType],
            });
            if (!targetHandle) return { canceled: true };
            conflictCopy = true;
          } else if (choice !== SAVE_CONFLICT_CHOICE.OVERWRITE) {
            return { canceled: true, conflict: true };
          }
        }
      }
      const writtenFingerprint = await bytesFingerprint(fileBytes);
      const writable = await targetHandle.createWritable();
      await writable.write(fileBytes);
      await writable.close();

      // FSA has no atomic temp+rename here, so re-read after the write and
      // report a concurrent change instead of claiming success.
      const afterFingerprint =
        typeof targetHandle.getFile === "function"
          ? await readFileFingerprint(null, targetHandle)
          : null;
      const writeIntact =
        !afterFingerprint || afterFingerprint === writtenFingerprint;

      if (!preserveWorkingDocument) {
        store.setFileHandle?.(targetHandle);
        store.setFileName?.(targetHandle.name);
        // A concurrent writer invalidates the claim that this save is on disk.
        store.setIsDirty?.(!writeIntact);
        if (writeIntact) {
          store.setFileFingerprint?.(writtenFingerprint);
          store.setFileStamp?.(await readFileStamp(null, targetHandle));
          await retireSavedDrafts(store, pages);
        }
      }

      if (!preserveWorkingDocument && enginesRef?.current) {
        for (const entry of enginesRef.current.values()) {
          entry?.engine?.markApplied?.();
        }
      }
      addRecentFile({ name: targetHandle.name, path: null, preview: primaryPreview });
      return {
        success: writeIntact,
        fileName: targetHandle.name,
        ...(conflictCopy ? { conflictCopy: true } : {}),
        ...(writeIntact ? {} : { conflict: true, uncertain: true }),
      };
    }
  }

  // 3. Fallback Web Browser Download
  const blob = new Blob([fileBytes], { type: SAVE_FORMATS[format].mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = finalSuggestedName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);

  if (!preserveWorkingDocument) {
    store.setFileName?.(finalSuggestedName);
    store.setIsDirty?.(false);
    await retireSavedDrafts(store, pages);
  }
  if (!preserveWorkingDocument && enginesRef?.current) {
    for (const entry of enginesRef.current.values()) {
      entry?.engine?.markApplied?.();
    }
  }
  addRecentFile({ name: finalSuggestedName, path: null, preview: primaryPreview });
  return { success: true, fileName: finalSuggestedName };
}

/** Picks a name that does not yet exist in the workspace. */
function uniqueWorkspaceName(desired, files) {
  const names = new Set(files.map((file) => file.name).filter(Boolean));
  if (!names.has(desired)) return desired;
  const stem = desired.replace(/\.voo$/i, "");
  for (let index = 2; index < 10000; index++) {
    const candidate = `${stem} (${index}).voo`;
    if (!names.has(candidate)) return candidate;
  }
  return `${stem} (${Date.now()}).voo`;
}

function workspaceNameOf(store) {
  const raw = String(store.fileName || "Untitled.voo").split(/[/\\]/).pop() || "Untitled.voo";
  return /\.voo$/i.test(raw) ? raw : `${raw}.voo`;
}

/** Drivers return raw bytes, an ArrayBuffer or a `{ ok, bytes }` envelope. */
function readBytesOf(result) {
  if (!result) return null;
  if (result instanceof Uint8Array) return result;
  if (result instanceof ArrayBuffer || ArrayBuffer.isView(result)) return new Uint8Array(result);
  if (result.ok === false) return null;
  const bytes = result.bytes;
  if (bytes instanceof Uint8Array) return bytes;
  if (bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes)) return new Uint8Array(bytes);
  if (Array.isArray(bytes)) return new Uint8Array(bytes);
  return null;
}

/**
 * Writes the open project through the workspace storage API without a dialog.
 * It only overwrites the file it loaded when the bytes on disk still match the
 * last known fingerprint; otherwise it writes a collision-safe copy.
 */
export async function autoSaveVooProject({
  store = useDesignStore.getState(),
  enginesRef = null,
  snapshotsRef = null,
  workspace = workspaceStorage,
  isCurrent = () => true,
} = {}) {
  if (!store || !(store.nodes || []).length) return { skipped: true, reason: "empty" };
  // Identity of the state this write is based on. Any later edit replaces it.
  const startState = store === useDesignStore.getState() ? store : null;
  const stateUnchanged = () => !startState || useDesignStore.getState() === startState;
  const { vooFile, pages, primaryPreview } = await buildProjectVooFile({
    store,
    enginesRef,
    snapshotsRef,
    withPreview: false,
  });
  const fileBytes = encodeVooBinary(vooFile);
  const fingerprint = await bytesFingerprint(fileBytes);
  const files = await workspace.scanFiles().catch(() => []);
  const target = store.filePath
    ? files.find((file) => file.path === store.filePath)
    : store.fileName
      ? files.find((file) => file.name === store.fileName)
      : null;

  let writeName = uniqueWorkspaceName(workspaceNameOf(store), files);
  let writeFolder = null;
  let overwrite = false;
  let conflictCopy = false;

  if (target) {
    let diskFingerprint = null;
    try {
      const diskBytes = readBytesOf(await workspace.readFileBytes(target.path || target.id));
      diskFingerprint = diskBytes ? await bytesFingerprint(diskBytes) : null;
    } catch {
      // Unreadable target: treat it as changed and write a copy instead.
    }
    const unchanged = store.fileFingerprint
      ? diskFingerprint === store.fileFingerprint
      : diskFingerprint === fingerprint;
    if (unchanged) {
      // Nothing to write: the file already holds exactly these bytes. This is
      // also what ends the retry loop when an edit could not clear `isDirty`.
      if (store.fileFingerprint === fingerprint) {
        const current = stateUnchanged() && isCurrent();
        if (current) store.setIsDirty?.(false);
        await retireSavedDrafts(store, pages);
        return {
          success: true,
          unchanged: true,
          filePath: target.path ?? null,
          fileName: target.name,
          ...(current ? {} : { stale: true }),
        };
      }
      writeName = target.name;
      writeFolder = target.folder ?? null;
      overwrite = true;
    } else {
      conflictCopy = true;
      writeName = uniqueWorkspaceName(target.name || writeName, files);
      writeFolder = target.folder ?? null;
    }
  }

  const written = await workspace.writeFileBytes(writeName, fileBytes, {
    overwrite,
    folder: writeFolder,
    category: "design",
    preview: primaryPreview,
  });
  if (!written?.ok) throw new Error(written?.error || "workspace_write_failed");
  const file = written.file ?? written;
  store.setFilePath?.(file.path ?? null);
  store.setFileName?.(file.name ?? writeName);
  store.setFileFingerprint?.(fingerprint);
  store.setFileStamp?.(
    file.updatedAt != null ? `${file.updatedAt}:${file.size ?? fileBytes.length}` : null,
  );
  // An edit made while the write was in flight is not covered by it.
  const current = stateUnchanged() && isCurrent();
  if (current) store.setIsDirty?.(false);
  addRecentFile({
    name: file.name ?? writeName,
    path: file.path ?? null,
    preview: primaryPreview,
    // It is in the workspace now, even when the driver has no path.
    isDraft: false,
  });
  await retireSavedDrafts(store, pages);
  return {
    success: true,
    filePath: file.path ?? null,
    fileName: file.name ?? writeName,
    ...(conflictCopy ? { conflictCopy: true } : {}),
    ...(current ? {} : { stale: true }),
  };
}

/**
 * Opens a .voo file into the current VOO Design application.
 */
/** PSD is binary, so it is read as bytes; `.voo` / `.json` stay text. */
function isBinaryDesignName(name) {
  return /\.(psd|fig)$/i.test(name ?? "");
}

/** Converts a picked PSD or Figma file to a `.voo` envelope, by extension. */
async function binaryDesignToVooFile(bytes, sourceName, callbacks = {}) {
  if (/\.fig$/i.test(sourceName)) {
    const { vooFile, fonts, figSource } = await importFigFile(bytes, callbacks);
    return { vooFile, fonts, figSource };
  }
  const { psdBytesToVooFile } = await import("./psd_to_voo.js");
  const header = ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes);
  // The decoder can uncompress channel data in place. Capture the original
  // before reading it so a 16/32-bit Save As can keep every native sample.
  const original = [16, 32].includes(header[23]) ? new Blob([bytes]) : null;
  const vooFile = psdBytesToVooFile(bytes);
  let psdSource = null;
  if (original) {
    const { promoteFixedPageToFrame } = await import("../editor/page_to_canvas_root.js");
    const { rememberPsdSource } = await import("./psd-source.js");
    vooFile.document = promoteFixedPageToFrame(vooFile.document);
    psdSource = rememberPsdSource(original, vooFile.document, vooFile.assets);
  }
  return { vooFile, fonts: [], figSource: null, psdSource };
}

/** Opens a picked PSD as a new, unsaved design: its layers become editable nodes. */
async function openBinaryDesignSource({ store, bytes, sourceName, sourcePath, handle, fileFingerprint = null, fileStamp = null, onProgress: userOnProgress, onChunk }) {
  const onProgress = (p) => {
    if (/\.fig$/i.test(sourceName)) {
      const pct = typeof p?.percent === "number" ? Math.round(p.percent) : null;
      const baseLabel = t("loading.importingFigma");
      const progressLabel = pct !== null ? `${baseLabel} (${pct}%)` : baseLabel;
      store.setDocumentLoading?.(progressLabel);
    }
    userOnProgress?.(p);
  };
  if (/\.fig$/i.test(sourceName)) {
    store.setDocumentLoading?.(t("loading.importingFigma"));
  }
  const pendingImageBlobs = new Map();
  const flushImageBlobs = () => {
    if (pendingImageBlobs.size === 0) return;
    const nextImages = mergeBlobsAsUrls(
      useDesignStore.getState().images,
      pendingImageBlobs,
    );
    useDesignStore.setState({ images: nextImages });
    pendingImageBlobs.clear();
  };
  const onAsset = async ({ assetId, buffer }) => {
    const blob = new Blob([buffer]);
    await putImage(assetId, blob);
    pendingImageBlobs.set(assetId, blob);
    if (pendingImageBlobs.size >= 16) flushImageBlobs();
  };
  const { vooFile, fonts, figSource, psdSource } = await binaryDesignToVooFile(bytes, sourceName, {
    onProgress,
    onChunk,
    onAsset: /\.fig$/i.test(sourceName) ? onAsset : undefined,
  });
  flushImageBlobs();
  if (vooFile) {
    if (!vooFile.assets && vooFile.images) {
      vooFile.assets = vooFile.images;
    }
    if (!vooFile.images && vooFile.assets) {
      vooFile.images = vooFile.assets;
    }
  }
  const fileAssets = {
    ...(vooFile?.images ?? {}),
    ...(vooFile?.assets ?? {}),
  };
  if (Object.keys(fileAssets).length > 0) {
    await hydrateVooImages(vooFile);
    if (store && typeof store.putImageState === "function") {
      for (const [id, dataUrl] of Object.entries(fileAssets)) {
        store.putImageState(id, dataUrl);
      }
    }
  }
  // A PSD keeps its name and location, so saving writes it back in place.
  // A Figma file saves as a copy: its name gets a "(VOO)" suffix and no filePath,
  // so saving asks for a location and never overwrites the source.
  const keepsSource = isPsdFileName(sourceName);
  const fileName = keepsSource
    ? sourceName
    : `${sourceName.replace(/\.fig$/i, "")} (VOO).fig`;
  store.loadVooProject?.({
    vooData: vooFile,
    filePath: keepsSource ? sourcePath : null,
    fileName,
    fileHandle: keepsSource ? handle : null,
    fileFingerprint,
    fileStamp,
    figSource,
    psdSource,
  });
  addRecentFile({ name: sourceName, path: sourcePath, preview: null });
  // Families the editor does not ship: they show in the design with a fallback face.
  const missingFonts = fonts.filter((font) => !font.available);
  return { success: true, fileName, filePath: keepsSource ? sourcePath : null, missingFonts };
}

/**
 * Opens a `.voo` (binary or legacy JSON), a PSD or a Figma file from a picked
 * file, a recent path, or the native dialog.
 */
/**
 * Waits for the document to reach the screen before the overlay lifts. Frames
 * are preferred, but browsers pause requestAnimationFrame in hidden or occluded
 * windows, so a timer caps the wait: the overlay must never stay up for good.
 */
function waitForPaint() {
  const frames = new Promise((resolve) => {
    if (typeof requestAnimationFrame !== "function") {
      resolve();
      return;
    }
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
  const cap = new Promise((resolve) => setTimeout(resolve, 150));
  return Promise.race([frames, cap]);
}

/**
 * Opens a document behind a loading overlay. The overlay stays up while the file
 * is read, converted (a Figma import can take seconds) and loaded, and lifts only
 * after the canvas has painted, so a half-imported document is never shown.
 */
export async function openVooProject(options = {}) {
  const store = options.store ?? useDesignStore.getState();
  store.setDocumentLoading?.(t("loading.openingDocument"));
  try {
    return await openVooProjectUnlocked(options);
  } finally {
    await waitForPaint();
    store.setDocumentLoading?.(null);
  }
}

async function openVooProjectUnlocked({
  store = useDesignStore.getState(),
  fileOrPath = null,
  pickedSource,
  onImageSource = null,
} = {}) {
  const source = pickedSource === undefined
    ? await pickProjectSource({ fileOrPath })
    : pickedSource;
  if (!source) return { canceled: true };

  // Bitmaps are placed on the current page instead of being parsed as a
  // document. The editor owns the live engine, so opening the picker without
  // that handler would silently lose the selected pixels.
  if (isBitmapSourceName(source.name)) {
    if (typeof onImageSource !== "function") {
      throw new Error("bitmap-import-needs-editor");
    }
    await onImageSource(source);
    return { success: true, kind: "image", fileName: source.name, filePath: source.path ?? null };
  }

  return openVooSource({ store, ...source });
}

/**
 * Opens an SVG as an editable design. It keeps the `.svg` name and its file
 * location, so saving writes back to the same file.
 */
async function openSvgSource({ store, bytes, name, path, handle, fileFingerprint = null, fileStamp = null }) {
  const vooFile = svgBytesToVooFile(bytes);
  announceImportWarnings(vooFile.warnings, name);
  store.loadVooProject?.({
    vooData: vooFile,
    filePath: path,
    fileName: name,
    fileHandle: handle,
    fileFingerprint,
    fileStamp,
  });
  addRecentFile({ name, path, preview: null });
  return { success: true, fileName: name, filePath: path };
}

/**
 * Opens a Pen `.pen` document as a new, unsaved VOO design. The source name
 * keeps a "(Pen)" suffix (and the `.pen` extension) so Save As proposes a
 * `.voo` beside it and never writes over the Pen file itself.
 */
async function openPenSource({ store, bytes, name, path, handle, fileFingerprint = null, fileStamp = null }) {
  // `penImport.*` ships in its own dictionary slice; before that slice is
  // wired into the locale, keep showing the generic opening label.
  const importing = t("penImport.importing");
  store.setDocumentLoading?.(
    importing === "penImport.importing" ? t("loading.openingDocument") : importing,
  );
  const base = name.replace(/\.pen$/i, "").trim() || "Pen Import";
  const result = await penBytesToVooFile(bytes, {
    fileName: name,
    filePath: path,
    dirHandle: handle?.kind === "directory" ? handle : null,
    fileHandle: handle?.kind === "file" ? handle : null,
    pageLabel: base,
  });
  await hydrateVooImages(result.vooFile);
  const fileName = `${base} (Pen).pen`;
  store.loadVooProject?.({
    vooData: result.vooFile,
    filePath: null,
    fileName,
    fileHandle: null,
    fileFingerprint,
    fileStamp,
  });
  addRecentFile({ name, path, preview: null });
  return {
    success: true,
    fileName,
    filePath: null,
    warnings: result.warnings,
    missingFonts: result.missingFonts,
  };
}

/** Loads one already-read file: PSD, Figma and Pen convert; `.voo` parses by its format. */
async function openVooSource({ store, bytes, name, path, handle }) {
  // One fingerprint/stamp for every open path, not only `.voo`, so a save back
  // to the source file can detect changes made by another window.
  const fileFingerprint = await bytesFingerprint(bytes);
  const fileStamp = await readFileStamp(path, handle);
  if (
    path &&
    typeof window !== "undefined" &&
    window.electronAPI?.readdir &&
    window.electronAPI?.statFile &&
    window.electronAPI?.deleteFile
  ) {
    // Best effort: a cleanup failure must never block opening the document.
    await cleanupStaleSaveTemps({ targetPath: path }).catch(() => {});
  }
  if (isSvgFileName(name)) {
    return openSvgSource({ store, bytes, name, path, handle, fileFingerprint, fileStamp });
  }
  if (isPenFileName(name)) {
    return openPenSource({ store, bytes, name, path, handle, fileFingerprint, fileStamp });
  }
  if (isBinaryDesignName(name)) {
    return openBinaryDesignSource({ store, bytes, sourceName: name, sourcePath: path, handle, fileFingerprint, fileStamp });
  }
  // Snapshot packages are a zip holding document.voo: unwrap before the
  // regular envelope validation so Open accepts both formats.
  if (isSnapshotZipName(name) || isZipBytes(bytes)) {
    const snapshot = extractSnapshotZip(bytes);
    if (!snapshot) {
      if (isPptxPackage(bytes)) throw new Error(t("welcome.recent.pptxUnsupported"));
      throw new Error("Invalid snapshot package");
    }
    bytes = snapshot.vooBytes;
    name = snapshot.name || String(name).replace(/\.zip$/i, ".voo");
  }

  const raw = isVooBinary(bytes)
    ? decodeVooBinary(bytes)
    : JSON.parse(new TextDecoder().decode(bytes));
  // Early 1.0 builds wrote the envelope tag as "voo"; upgrade it in memory so
  // those files open (and the next save writes the current tag).
  const parsed = normalizeVooFile(raw);
  if (!isValidVooFile(parsed)) {
    const version = parsed?.version;
    throw new Error(typeof version === "number"
      ? `Invalid .voo file format: version ${version} is not supported (this build reads versions ${VOO_SUPPORTED_VERSIONS.join(", ")})`
      : "Invalid .voo file format");
  }

  await hydrateVooImages(parsed);

  store.loadVooProject?.({
    vooData: parsed,
    filePath: path,
    fileName: name || "Untitled.voo",
    fileHandle: handle,
    fileFingerprint,
    fileStamp,
  });

  addRecentFile({
    name: name || "Untitled.voo",
    path,
    preview: parsed?.preview || null,
  });

  return {
    success: true,
    fileName: name || "Untitled.voo",
    filePath: path,
  };
}

/** Whether this build can touch local files at all. */
export function localFilesAvailable() {
  return true;
}

/**
 * Resolves the default save path inside the active workspace directory.
 */
export async function resolveWorkspaceDefaultSavePath(suggestedName) {
  try {
    const config = await workspaceStorage.getConfig();
    if (config?.type === "electron" && config?.path) {
      const sep = config.path.includes("\\") ? "\\" : "/";
      const trimmed = config.path.endsWith(sep)
        ? config.path.slice(0, -1)
        : config.path;
      return `${trimmed}${sep}${suggestedName}`;
    }
    if (
      config?.path &&
      config.type !== "web-idb" &&
      config.type !== "web-fsa" &&
      !config.path.startsWith("Virtual") &&
      !config.path.startsWith("Browser")
    ) {
      const sep = config.path.includes("\\") ? "\\" : "/";
      const trimmed = config.path.endsWith(sep)
        ? config.path.slice(0, -1)
        : config.path;
      return `${trimmed}${sep}${suggestedName}`;
    }
  } catch {}
  return suggestedName;
}


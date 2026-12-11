import { mediaExportFilename } from "../shared/media-export.js";
import { dataUrlToBlob } from "../shared/db_wire.js";

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

const RETRYABLE_WRITE = /EAGAIN|EBUSY|EINTR|ETIMEDOUT/i;

/**
 * Writes an export and removes a partial file when the write fails.
 * A full disk is reported immediately; a transient error gets one retry.
 */
export async function writeExportWithCleanup({
  path, payload, write, cleanup, retries = 1,
}) {
  let attempts = 0;
  let lastError = null;
  while (attempts <= retries) {
    attempts += 1;
    try {
      await write(path, payload);
      return { ok: true, attempts };
    } catch (error) {
      lastError = error;
      try { await cleanup?.(path); } catch { /* cleanup is best effort */ }
      if (attempts <= retries && RETRYABLE_WRITE.test(String(error?.code ?? error?.message ?? error))) {
        continue;
      }
      break;
    }
  }
  const failure = new Error("EXPORT_WRITE_FAILED");
  failure.code = "EXPORT_WRITE_FAILED";
  failure.cause = lastError;
  throw failure;
}

/** Save a media file; a cancelled native dialog produces no success receipt. */
export async function saveMediaExport({
  dataUrl,
  blob,
  name,
  format,
  title,
  signal,
}) {
  signal?.throwIfAborted();
  if (!blob && (typeof dataUrl !== "string" || !dataUrl.startsWith("data:"))) {
    throw new Error("EXPORT_DATA_INVALID");
  }
  const filename = mediaExportFilename(name, format);
  const bridge = globalThis.window?.vooElectron
    ?? globalThis.window?.electronAPI
    ?? globalThis.window?.bridge?.media;
  let path = null;
  if (bridge?.chooseExportPath && bridge.writeImageFile) {
    path = await bridge.chooseExportPath({ name: filename, format, title });
    // A native dialog may resolve after its editor was closed or replaced.
    // Cancellation must be checked before any bytes reach the selected path.
    signal?.throwIfAborted();
    if (!path) return null;
    const payload = blob ? await blobToDataUrl(blob) : dataUrl;
    signal?.throwIfAborted();
    const remove = bridge.deleteFile ?? bridge.removeFile ?? bridge.deletePermanently;
    await writeExportWithCleanup({
      path,
      payload,
      write: (target, data) => bridge.writeImageFile(target, data),
      cleanup: remove ? (target) => remove.call(bridge, target) : undefined,
    });
  } else if (bridge?.isTauri && bridge.platform === "darwin" && bridge.saveFileDialog && bridge.writeFileBytes) {
    path = await bridge.saveFileDialog({ defaultPath: filename, title });
    signal?.throwIfAborted();
    if (!path) return null;
    const bytes = await (blob ?? dataUrlToBlob(dataUrl)).arrayBuffer();
    signal?.throwIfAborted();
    const remove = bridge.deleteFile ?? bridge.removeFile ?? bridge.deletePermanently;
    await writeExportWithCleanup({
      path,
      payload: new Uint8Array(bytes),
      write: (target, data) => bridge.writeFileBytes(target, data),
      cleanup: remove ? (target) => remove.call(bridge, target) : undefined,
    });
  } else {
    // Chromium ignores `download` for some oversized data URLs, which makes the
    // save dialog title fall back to the data:image/png;base64 payload. A Blob
    // URL keeps the chosen filename and avoids holding the whole base64 string
    // in the navigation path.
    const objectUrl = typeof globalThis.URL?.createObjectURL === "function"
      ? globalThis.URL.createObjectURL(blob ?? dataUrlToBlob(dataUrl))
      : null;
    const link = document.createElement("a");
    link.href = objectUrl ?? (blob ? await blobToDataUrl(blob) : dataUrl);
    signal?.throwIfAborted();
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    if (objectUrl) setTimeout(() => globalThis.URL.revokeObjectURL(objectUrl), 1000);
  }
  signal?.throwIfAborted();
  const receipt = { path, name: path?.split(/[\\/]/).pop() || filename };
  window.dispatchEvent(
    new CustomEvent("voo:export-complete", { detail: receipt }),
  );
  return receipt;
}

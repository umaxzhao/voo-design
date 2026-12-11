/**
 * Pure model-management decisions for the local model library: what a delete
 * would free and whether deleting is safe right now.
 */

/** Real on-disk size when the engine reported it, otherwise the catalog size. */
export function freedBytesForModel(model) {
  const onDisk = Number(model?.sizeBytes) || 0;
  if (onDisk > 0) return onDisk;
  return Number(model?.expectedBytes) || 0;
}

/**
 * Why Delete is unavailable, or "" when it is allowed. A running download wins
 * over every other reason: deleting under it would corrupt the install.
 */
export function deleteBlockedReason({
  busy = false,
  downloading = false,
  connected = false,
  hasDesktopBridge = false,
} = {}) {
  if (downloading) return "downloading";
  if (busy) return "busy";
  if (!connected && !hasDesktopBridge) return "disconnected";
  return "";
}

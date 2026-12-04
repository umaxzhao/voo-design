/**
 * Renderer-side client facade for the native Swift Hunyuan3D-Swift (`hy3d`)
 * sidecar exposed on `window.vooDesktop.hy3dSwift`.
 */

export function getHy3dSwiftBridge() {
  if (typeof window === "undefined") return null;
  return window.vooDesktop?.hy3dSwift ?? null;
}

export function isHy3dSwiftAvailable() {
  return Boolean(getHy3dSwiftBridge());
}

export async function getHy3dSwiftStatus(overrides = {}) {
  const bridge = getHy3dSwiftBridge();
  if (!bridge?.status) {
    return {
      available: false,
      supported: false,
      ready: false,
      binaryFound: false,
      metallibFound: false,
      slots: [],
    };
  }
  const status = await bridge.status(overrides);
  return { available: true, ...status };
}

export async function setHy3dSwiftConfig(config) {
  const bridge = getHy3dSwiftBridge();
  if (!bridge?.setConfig) return { ok: false, code: "hy3d.desktopOnly" };
  return await bridge.setConfig(config);
}

export async function chooseHy3dBinary() {
  const bridge = getHy3dSwiftBridge();
  if (!bridge?.chooseBinary) return { ok: false, code: "hy3d.desktopOnly" };
  return await bridge.chooseBinary();
}

export async function chooseHy3dWeightsDir() {
  const bridge = getHy3dSwiftBridge();
  if (!bridge?.chooseWeightsDir) return { ok: false, code: "hy3d.desktopOnly" };
  return await bridge.chooseWeightsDir();
}

export async function downloadHy3dWeights(options = {}) {
  const bridge = getHy3dSwiftBridge();
  if (!bridge?.downloadWeights) return { ok: false, code: "hy3d.desktopOnly" };
  return await bridge.downloadWeights(options);
}

export async function cancelHy3dDownload() {
  const bridge = getHy3dSwiftBridge();
  if (!bridge?.cancelDownload) return { ok: false, code: "hy3d.desktopOnly" };
  return await bridge.cancelDownload();
}

export function onHy3dDownloadProgress(handler) {
  const bridge = getHy3dSwiftBridge();
  if (!bridge?.onDownloadProgress) return () => {};
  return bridge.onDownloadProgress(handler);
}

export async function runHy3dImageTo3D(options = {}) {
  const bridge = getHy3dSwiftBridge();
  if (!bridge?.run) return { ok: false, code: "hy3d.desktopOnly" };
  return await bridge.run(options);
}

export async function cancelHy3dJob(jobId = null) {
  const bridge = getHy3dSwiftBridge();
  if (!bridge?.cancel) return { ok: false, code: "hy3d.desktopOnly" };
  return await bridge.cancel(jobId);
}

export function onHy3dProgress(handler) {
  const bridge = getHy3dSwiftBridge();
  if (!bridge?.onProgress) return () => {};
  return bridge.onProgress(handler);
}

export async function saveHy3dGlb({ glbBase64, defaultName = "model.glb" } = {}) {
  const bridge = getHy3dSwiftBridge();
  if (bridge?.saveGlb) {
    return await bridge.saveGlb({ glbBase64, defaultName });
  }
  // Browser fallback download
  if (typeof document !== "undefined" && glbBase64) {
    const blob = glbBase64ToBlob(glbBase64);
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = defaultName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true, filePath: defaultName };
  }
  return { ok: false, code: "hy3d.desktopOnly" };
}

export function glbBase64ToBytes(base64) {
  if (typeof base64 !== "string" || !base64) return new Uint8Array(0);
  if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(base64, "base64");
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function glbBase64ToBlob(base64) {
  return new Blob([glbBase64ToBytes(base64)], { type: "model/gltf-binary" });
}

export async function blobToBase64(blob) {
  if (!blob) return "";
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

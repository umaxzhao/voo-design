import { getImageBlob } from "../store/db.js";
import { blobToBase64, saveHy3dGlb } from "../../shared/hy3d_swift_client.js";

/**
 * Shared domain operation for exporting a `model3d` canvas node as a `.glb` file.
 * Uses native desktop save dialog when available, with browser download fallback.
 */
export async function exportModel3dNodeGlb(node) {
  if (!node || node.kind !== "model3d") {
    return { ok: false, code: "hy3d.error.invalidInput" };
  }
  let blob = node.assetId ? await getImageBlob(node.assetId) : null;
  if (!blob && typeof node.src === "string" && node.src) {
    const resp = await fetch(node.src);
    if (resp.ok) blob = await resp.blob();
  }
  if (!blob) {
    return { ok: false, code: "hy3d.error.invalidInput" };
  }
  const glbBase64 = await blobToBase64(blob);
  const defaultName = `${(node.name || "model").replace(/\.glb$/i, "")}.glb`;
  return saveHy3dGlb({ glbBase64, defaultName });
}

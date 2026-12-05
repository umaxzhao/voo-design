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

/**
 * Captures the current rendered camera angle of a `model3d` canvas node as a
 * high-resolution PNG and inserts it as an editable image layer right beside it.
 */
export async function snapshotModel3dNodeToImage(engine, node) {
  if (!engine || !node || node.kind !== "model3d") {
    return { ok: false, code: "hy3d.error.invalidInput" };
  }
  const dataUrl =
    typeof engine.exportSelectionPngAsync === "function"
      ? await engine.exportSelectionPngAsync([node.id], { transparent: true, scale: 2 })
      : typeof engine.exportSelectionPng === "function"
        ? engine.exportSelectionPng([node.id], { transparent: true, scale: 2 })
        : null;
  if (!dataUrl || typeof dataUrl !== "string") {
    return { ok: false, code: "hy3d.error.invalidInput" };
  }
  const width = Math.max(1, Number(node.width) || 320);
  const height = Math.max(1, Number(node.height) || 320);
  const x = (Number(node.x) || 0) + width + 32;
  const y = Number(node.y) || 0;
  const name = `${(node.name || "3D").replace(/\.glb$/i, "")} Snapshot`;

  if (
    typeof engine.prepareImageInsertion === "function" &&
    typeof engine.insertPreparedImages === "function"
  ) {
    const prepared = await engine.prepareImageInsertion(dataUrl);
    const inserted = engine.insertPreparedImages([
      { prepared, x, y, width, height, name },
    ]);
    return { ok: true, node: inserted?.[0] ?? null };
  }
  if (typeof engine.insertImage === "function") {
    const inserted = await engine.insertImage(dataUrl, { x, y, width, height, name });
    return { ok: true, node: inserted ?? null };
  }
  return { ok: false, code: "hy3d.error.invalidInput" };
}

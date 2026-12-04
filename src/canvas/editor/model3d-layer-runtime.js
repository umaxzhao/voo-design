import { getImageBlob } from "../store/db.js";
import { parseGlbMesh, renderGlbMeshToCanvas } from "./glb_preview.js";

function renderSignature(node) {
  const m = node.model ?? {};
  const r = m.rotation ?? {};
  const c = m.camera ?? {};
  return JSON.stringify([
    Math.round(node.width ?? 360),
    Math.round(node.height ?? 360),
    r.x ?? 0,
    r.y ?? 0,
    r.z ?? 0,
    m.scale ?? 1,
    c.azimuth ?? 32,
    c.elevation ?? 18,
    c.distance ?? 2.7,
    c.fov ?? 40,
    m.color ?? "#d4d4d8",
    m.metalness ?? 0.12,
    m.roughness ?? 0.68,
    m.exposure ?? 1,
    m.environment ?? "studio",
    Boolean(m.wireframe),
  ]);
}

/**
 * Owns one parsed GLB mesh + cached rendered preview canvas per `model3d`
 * layer, mirroring `createVideoLayerRuntime`.
 */
export function createModel3dLayerRuntime(onChange, onError = () => {}) {
  const entries = new Map();
  let disposed = false;

  function rerenderEntry(entry, node) {
    if (!entry.mesh || typeof document === "undefined") return;
    const sig = renderSignature(node);
    if (entry.signature === sig && entry.canvas) return;
    entry.signature = sig;
    if (!entry.canvas) entry.canvas = document.createElement("canvas");
    const aspect = Math.max(0.25, Math.min(4, (node.width || 360) / Math.max(1, node.height || 360)));
    const targetH = Math.min(512, Math.max(128, Math.round(node.height || 360)));
    const targetW = Math.min(512, Math.max(128, Math.round(targetH * aspect)));
    entry.canvas.width = targetW;
    entry.canvas.height = targetH;
    renderGlbMeshToCanvas(entry.mesh, entry.canvas, node.model ?? {});
    entry.ready = true;
  }

  async function loadBufferForNode(node) {
    if (node.assetId) {
      const blob = await getImageBlob(node.assetId);
      if (blob) return await blob.arrayBuffer();
    }
    if (typeof node.src === "string" && node.src) {
      const resp = await fetch(node.src);
      if (resp.ok) return await resp.arrayBuffer();
    }
    return null;
  }

  function ensure(node) {
    const current = entries.get(node.id);
    if (current && current.assetId === node.assetId && current.src === node.src) {
      if (current.mesh) rerenderEntry(current, node);
      return;
    }
    const entry = {
      assetId: node.assetId,
      src: node.src,
      mesh: null,
      canvas: null,
      signature: "",
      ready: false,
    };
    entries.set(node.id, entry);

    void loadBufferForNode(node)
      .then((buffer) => {
        if (disposed || entries.get(node.id) !== entry) return;
        if (!buffer) {
          onError(node.id, new Error("3D model source is unavailable"));
          return;
        }
        entry.mesh = parseGlbMesh(buffer);
        rerenderEntry(entry, node);
        onChange();
      })
      .catch((error) => {
        if (!disposed && entries.get(node.id) === entry) {
          onError(node.id, error);
        }
      });
  }

  function frame(node) {
    const entry = entries.get(node.id);
    return entry?.ready ? entry.canvas : null;
  }

  function meshOf(node) {
    return entries.get(node.id)?.mesh ?? null;
  }

  function prune(ids) {
    for (const id of [...entries.keys()]) {
      if (!ids.has(id)) entries.delete(id);
    }
  }

  function dispose() {
    disposed = true;
    entries.clear();
  }

  return { ensure, frame, meshOf, prune, dispose };
}

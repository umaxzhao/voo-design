import { getImageBlob } from "../store/db.js";
import { parseGlbMesh, releaseGlbMeshBuffers, renderGlbMeshToCanvas, decodeGlbTextures } from "./glb_preview.js";
import { loadEnvironmentSource } from "./environment_image.js";

const requestFrame =
  typeof requestAnimationFrame === "function"
    ? requestAnimationFrame
    : (callback) => setTimeout(callback, 16);
const cancelFrame =
  typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : clearTimeout;

// Limit both axes together. Clamping width alone stretches wide models on paint.
export function modelPreviewSize(node) {
  const aspect = Math.max(0.25, Math.min(4, (node.width || 360) / Math.max(1, node.height || 360)));
  const height = Math.min(512, 512 / aspect, Math.max(128, 128 / aspect, node.height || 360));
  return { width: Math.round(height * aspect), height: Math.round(height) };
}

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
    m.environmentAssetId ?? null,
    m.environmentIntensity ?? 1,
    JSON.stringify(m.materialGraph ?? null),
    Boolean(m.wireframe),
  ]);
}

/**
 * Owns one parsed GLB mesh + cached rendered preview canvas per `model3d`
 * layer, mirroring `createVideoLayerRuntime`.
 */
export function createModel3dLayerRuntime(onChange, onError = () => {}) {
  const entries = new Map();
  const pending = new Map();
  let frameRequest = 0;
  let disposed = false;

  function rerenderEntry(entry, node) {
    pending.set(entry, node);
    if (frameRequest) return;
    frameRequest = requestFrame(() => {
      frameRequest = 0;
      if (disposed) return;
      for (const [pendingEntry, pendingNode] of pending) {
        pending.delete(pendingEntry);
        renderEntryNow(pendingEntry, pendingNode);
      }
    });
  }

  function renderEntryNow(entry, node) {
    if (!entry.mesh || typeof document === "undefined") return;
    const sig = renderSignature(node);
    if (entry.signature === sig && entry.canvas) return;
    entry.signature = sig;
    if (!entry.canvas) entry.canvas = document.createElement("canvas");
    const size = modelPreviewSize(node);
    entry.canvas.width = size.width;
    entry.canvas.height = size.height;
    renderGlbMeshToCanvas(entry.mesh, entry.canvas, {
      ...(node.model ?? {}),
      environmentSource: entry.environment ?? null,
    });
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
      environment: null,
      environmentAssetId: null,
    };
    entries.set(node.id, entry);

    void loadBufferForNode(node)
      .then(async (buffer) => {
        if (disposed || entries.get(node.id) !== entry) return;
        if (!buffer) {
          onError(node.id, new Error("3D model source is unavailable"));
          return;
        }
        entry.mesh = parseGlbMesh(buffer);
        await decodeGlbTextures(entry.mesh);
        if (node.model?.environmentAssetId) {
          if (entry.environmentAssetId !== node.model.environmentAssetId) {
            const blob = await getImageBlob(node.model.environmentAssetId).catch(() => null);
            entry.environment = await loadEnvironmentSource(blob).catch(() => null);
            entry.environmentAssetId = node.model.environmentAssetId;
          }
        } else {
          entry.environment = null;
          entry.environmentAssetId = null;
        }
        if (disposed || entries.get(node.id) !== entry) return;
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
    for (const [id, entry] of [...entries.entries()]) {
      if (ids.has(id)) continue;
      entries.delete(id);
      pending.delete(entry);
      releaseGlbMeshBuffers(entry.mesh);
    }
  }

  function dispose() {
    disposed = true;
    if (frameRequest) cancelFrame(frameRequest);
    frameRequest = 0;
    pending.clear();
    for (const entry of entries.values()) releaseGlbMeshBuffers(entry.mesh);
    entries.clear();
  }

  return { ensure, frame, meshOf, prune, dispose };
}

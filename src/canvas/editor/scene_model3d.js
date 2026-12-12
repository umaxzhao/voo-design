import { getBaseDefaults, newId, NODE_KIND } from "./scene_doc_factory.js";
import { normalizeMaterialGraph } from "./material_graph.js";

const finite = (value, fallback) => (Number.isFinite(value) ? value : fallback);

export const DEFAULT_MODEL3D_STATE = Object.freeze({
  format: "glb",
  rotation: Object.freeze({ x: 14, y: -28, z: 0 }),
  scale: 1,
  camera: Object.freeze({ azimuth: 32, elevation: 18, distance: 3.3, fov: 40 }),
  color: "#d4d4d8",
  metalness: 0.12,
  roughness: 0.68,
  exposure: 1,
  environment: "studio",
  wireframe: false,
  materialGraph: null,
});

export function isModel3dNode(node) {
  return node?.kind === NODE_KIND.MODEL_3D;
}

export function normalizeModel3dNode(node) {
  const model = node?.model ?? {};
  const rotation = model.rotation ?? {};
  const camera = model.camera ?? {};
  return {
    ...node,
    assetId: typeof node.assetId === "string" ? node.assetId : null,
    src: typeof node.src === "string" ? node.src : null,
    model: {
      format: typeof model.format === "string" ? model.format : "glb",
      rotation: {
        x: finite(rotation.x, DEFAULT_MODEL3D_STATE.rotation.x),
        y: finite(rotation.y, DEFAULT_MODEL3D_STATE.rotation.y),
        z: finite(rotation.z, DEFAULT_MODEL3D_STATE.rotation.z),
      },
      scale: Math.max(0.01, Math.min(100, finite(model.scale, DEFAULT_MODEL3D_STATE.scale))),
      camera: {
        azimuth: finite(camera.azimuth, DEFAULT_MODEL3D_STATE.camera.azimuth),
        elevation: Math.max(-89, Math.min(89, finite(camera.elevation, DEFAULT_MODEL3D_STATE.camera.elevation))),
        distance: Math.max(0.2, Math.min(100, finite(camera.distance, DEFAULT_MODEL3D_STATE.camera.distance))),
        fov: Math.max(10, Math.min(150, finite(camera.fov, DEFAULT_MODEL3D_STATE.camera.fov))),
      },
      color: typeof model.color === "string" && /^#[\da-fA-F]{6}$/.test(model.color)
        ? model.color
        : DEFAULT_MODEL3D_STATE.color,
      metalness: Math.max(0, Math.min(1, finite(model.metalness, DEFAULT_MODEL3D_STATE.metalness))),
      roughness: Math.max(0, Math.min(1, finite(model.roughness, DEFAULT_MODEL3D_STATE.roughness))),
      exposure: Math.max(0, Math.min(10, finite(model.exposure, DEFAULT_MODEL3D_STATE.exposure))),
      environment: model.environment === "neutral" ? "neutral" : "studio",
      environmentAssetId:
        typeof model.environmentAssetId === "string" && model.environmentAssetId
          ? model.environmentAssetId
          : null,
      environmentIntensity: Math.max(0, Math.min(4, finite(model.environmentIntensity, 1))),
      materialGraph: normalizeMaterialGraph(model.materialGraph),
      wireframe: Boolean(model.wireframe),
      ...(Number.isFinite(model.vertices) ? { vertices: Math.round(model.vertices) } : {}),
      ...(Number.isFinite(model.faces) ? { faces: Math.round(model.faces) } : {}),
      ...(typeof model.mode === "string" ? { mode: model.mode } : {}),
      ...(typeof model.modelSlot === "string" ? { modelSlot: model.modelSlot } : {}),
      ...(typeof model.generator === "string" && model.generator.trim() ? { generator: model.generator.trim() } : {}),
      ...(typeof model.formaScript === "string" && model.formaScript.trim() ? { formaScript: model.formaScript } : {}),
    },
  };
}

export function createModel3dNode(options = {}) {
  const box = options.box ?? options;
  return normalizeModel3dNode({
    ...getBaseDefaults(),
    id: options.id ?? newId(),
    kind: NODE_KIND.MODEL_3D,
    x: finite(box.x, 0),
    y: finite(box.y, 0),
    width: Math.max(32, finite(box.width, 360)),
    height: Math.max(32, finite(box.height, 360)),
    assetId: options.assetId ?? null,
    src: options.src ?? null,
    ...(options.name ? { name: options.name } : {}),
    model: options.model ?? {},
  });
}

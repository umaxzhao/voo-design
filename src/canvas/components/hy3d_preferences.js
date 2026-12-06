import {
  HY3D_DEFAULT_PAINT_SLOT,
  HY3D_DEFAULT_SHAPE_SLOT,
  HY3D_MODE,
  HY3D_MODEL_SLOTS,
} from "../../shared/hy3d_swift_contract.js";

const STORAGE_KEY = "voo.hy3d.preferences.v1";

export const DEFAULT_HY3D_PREFERENCES = Object.freeze({
  mode: HY3D_MODE.SHAPE,
  shapeSlot: HY3D_DEFAULT_SHAPE_SLOT,
  paintSlot: HY3D_DEFAULT_PAINT_SLOT,
  steps: 30,
  octree: 256,
  quantize: 0,
  noSuperres: true,
});

export function loadHy3dPreferences() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_HY3D_PREFERENCES };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_HY3D_PREFERENCES };
    return {
      mode: parsed.mode === HY3D_MODE.GENERATE ? HY3D_MODE.GENERATE : HY3D_MODE.SHAPE,
      shapeSlot: typeof parsed.shapeSlot === "string" && parsed.shapeSlot ? parsed.shapeSlot : HY3D_DEFAULT_SHAPE_SLOT,
      paintSlot: typeof parsed.paintSlot === "string" && parsed.paintSlot ? parsed.paintSlot : HY3D_DEFAULT_PAINT_SLOT,
      steps: Number.isFinite(Number(parsed.steps)) ? Number(parsed.steps) : DEFAULT_HY3D_PREFERENCES.steps,
      octree: Number.isFinite(Number(parsed.octree)) ? Number(parsed.octree) : DEFAULT_HY3D_PREFERENCES.octree,
      quantize: Number.isFinite(Number(parsed.quantize)) ? Number(parsed.quantize) : DEFAULT_HY3D_PREFERENCES.quantize,
      noSuperres: typeof parsed.noSuperres === "boolean" ? parsed.noSuperres : DEFAULT_HY3D_PREFERENCES.noSuperres,
    };
  } catch {
    return { ...DEFAULT_HY3D_PREFERENCES };
  }
}

export function saveHy3dPreferences(prefs) {
  try {
    const next = { ...DEFAULT_HY3D_PREFERENCES, ...(prefs || {}) };
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return { ...DEFAULT_HY3D_PREFERENCES, ...(prefs || {}) };
  }
}

export function bitmapToPngDataUrl(bitmap) {
  if (!bitmap || typeof document === "undefined") return null;
  const w = bitmap.naturalWidth ?? bitmap.width;
  const h = bitmap.naturalHeight ?? bitmap.height;
  if (!w || !h) return null;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0, w, h);
  return canvas.toDataURL("image/png");
}

export function isHy3dReadyForPreferences(status, prefs = DEFAULT_HY3D_PREFERENCES) {
  if (!status?.available || !status?.binaryFound || !status?.metallibFound) {
    return false;
  }
  const slots = status.slots?.length ? status.slots : HY3D_MODEL_SLOTS;
  const shapeSlot = slots.find((s) => s.kind === "shape" && s.id === prefs.shapeSlot);
  if (!shapeSlot?.ready) return false;
  if (prefs.mode === HY3D_MODE.GENERATE) {
    const paintSlot = slots.find((s) => s.kind === "paint" && s.id === prefs.paintSlot);
    if (!paintSlot?.ready) return false;
  }
  return true;
}

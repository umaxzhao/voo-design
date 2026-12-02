import { MODEL_BASE_URL } from "../../shared/app_endpoints.js";
import { getSettingAsync } from "../../shared/settings.js";
import { IMAGENET_MEAN, IMAGENET_STD } from "./matting_transform.js";

/**
 * The cutout models the editor can run, as data.
 *
 * Everything that differs between exports lives here — input size,
 * normalisation, download size, licence — because that is what makes swapping
 * one for another a configuration change rather than a code change. The
 * pipeline reads these fields; it knows nothing about any particular model.
 */

/** Storage key for the chosen model; a plain string id. */
export const MATTING_MODEL_KEY = "ciw.mattingModel";

const RMBG_NORM = {
  mean: [0.5, 0.5, 0.5],
  std: [1.0, 1.0, 1.0],
};

export const MATTING_MODELS = [
  {
    id: "rmbg-1.4",
    url: `${MODEL_BASE_URL}/rmbg-1.4-fp16.onnx`,
    bytes: 88_217_533,
    inputSize: 1024,
    licence: "bria-rmbg-1.4",
    labelKey: "settings.weights.cutout",
    hintKey: "settings.matting.rmbgHint",
    ...RMBG_NORM,
  },
];

/** rembg's U2NetP export has a fused, full-resolution mask at output index zero. */
export const BUNDLED_MATTING_MODEL = {
  id: "u2netp",
  filename: "u2netp.onnx",
  bytes: 4_574_861,
  inputSize: 320,
  mean: IMAGENET_MEAN,
  std: IMAGENET_STD,
  labelKey: "settings.weights.u2netp",
};

/** Web and older desktop builds keep their existing model and cache. */
export const DEFAULT_MATTING_MODEL_ID = "rmbg-1.4";

/**
 * Resolves a stored id to a model.
 *
 * Falls back rather than throwing: a setting can outlive the model it names —
 * an id retired between releases, or a profile synced from a newer build —
 * and a cutout that quietly uses the default beats one that cannot run.
 */
export function resolveMattingModel(id) {
  return (
    MATTING_MODELS.find((model) => model.id === id) ??
    MATTING_MODELS.find((model) => model.id === DEFAULT_MATTING_MODEL_ID) ??
    MATTING_MODELS[0]
  );
}

export async function currentMattingModel() {
  const desktop = globalThis.window?.electronAPI;
  if (desktop?.isModelBundled && await desktop.isModelBundled(BUNDLED_MATTING_MODEL.filename)) {
    return BUNDLED_MATTING_MODEL;
  }
  const id = await getSettingAsync(MATTING_MODEL_KEY).catch(() => null);
  return resolveMattingModel(id);
}

/** A size a person can read, for the settings row. */
export function formatModelSize(bytes) {
  if (!(bytes > 0)) return "";
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

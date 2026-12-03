import { getImageDataUrl } from "./db.js";
import { deserialiseDocument, serialiseDocument } from "../editor/scene_model_serialization.js";

// Normalize the import and the current scene alike. Opening a page applies
// editor defaults, and JSON property insertion order isn't an artwork change.
function sceneKey(doc) {
  const scene = serialiseDocument(deserialiseDocument(doc));
  if (!scene.guides?.length) delete scene.guides;
  return JSON.stringify(scene, (_key, value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
}

export function rememberPsdSource(bytes, doc, assets) {
  return { bytes, canvasId: doc.canvasId, scene: sceneKey(doc), assets };
}

/** Original high-depth channels stay in this open document's session only. */
export async function unchangedPsdBytes(source, doc) {
  if (!source || doc.canvasId !== source.canvasId || sceneKey(doc) !== source.scene) return null;
  // An image or mask can be replaced under an existing asset identifier.
  for (const [id, expected] of Object.entries(source.assets)) {
    if (await getImageDataUrl(id) !== expected) return null;
  }
  return source.bytes.arrayBuffer();
}

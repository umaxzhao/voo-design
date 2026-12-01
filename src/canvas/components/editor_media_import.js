import { isEditorEngineReady } from "../editor-engine-events.js";
import { videoFileType } from "./editor_import_files.js";
import { t } from "../../shared/i18n.js";
import { addNode } from "../editor/doc_ops_nodes.js";
import { createVideoNode } from "../editor/scene-video.js";
import { deleteImage, putImage } from "../store/db.js";

/** Validate a decodable frame before publishing the asset or recording history. */
async function videoSize(file) {
  const video = document.createElement("video");
  const url = URL.createObjectURL(file);
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      const fail = () => reject(new Error(t("editor.media.importFailed")));
      timer = setTimeout(fail, 30000);
      video.onloadeddata = () => video.videoWidth && video.videoHeight
        ? resolve({ width: video.videoWidth, height: video.videoHeight }) : fail();
      video.onerror = fail;
      video.muted = true;
      video.preload = "auto";
      video.src = url;
    });
  } finally {
    clearTimeout(timer);
    video.onloadeddata = video.onerror = null;
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export function mediaImportTarget(engine) {
  const session = engine.getDocumentSession();
  const canvasId = engine.getDocument().canvasId;
  return () => isEditorEngineReady(engine) && engine.getDocumentSession() === session &&
    engine.getDocument().canvasId === canvasId;
}

export async function importEditorMediaFile(engine, file, point, isCurrent = mediaImportTarget(engine)) {
  const type = videoFileType(file);
  const blob = type === file.type ? file : file.slice(0, file.size, type);
  const size = await videoSize(blob);
  if (!isCurrent()) return;
  const assetId = crypto.randomUUID();
  await putImage(assetId, blob);
  try {
    if (!isCurrent()) {
      await deleteImage(assetId);
      return;
    }
    const doc = engine.getDocument();
    const scale = Math.min(1, doc.width / size.width, doc.height / size.height);
    const width = size.width * scale;
    const height = size.height * scale;
    const center = point ?? { x: doc.width / 2, y: doc.height / 2 };
    const node = createVideoNode({
      assetId, name: file.name, media: { muted: true },
      box: { x: Math.round(center.x - width / 2), y: Math.round(center.y - height / 2), width, height },
    });
    engine.setDoc(addNode(doc, node), { name: t("editor.media.import") });
    engine.selectExactly([node.id]);
    return node.id;
  } catch (error) {
    // Selection and notification callbacks can throw after the layer was committed.
    if (!engine.getDocument().nodes.some(node => node.assetId === assetId)) await deleteImage(assetId);
    throw error;
  }
}

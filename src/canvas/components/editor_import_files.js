/** Picker and drop share the browser-decodable image formats, including files
 * whose OS supplies no MIME type. PSD uses the existing document importer. */
export const EDITOR_IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "svg", "gif", "bmp", "avif", "ico"];
const VIDEO_TYPES = { mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4" };
const VIDEO_EXTENSIONS = Object.keys(VIDEO_TYPES);
export const EDITOR_MEDIA_ACCEPT = [
  "image/*", ...EDITOR_IMAGE_EXTENSIONS.map((ext) => `.${ext}`),
  ".psd", "video/*", ...VIDEO_EXTENSIONS.map((ext) => `.${ext}`),
  ".glb", "model/gltf-binary",
].join(",");

export function videoFileType(file) {
  if (file?.type?.startsWith("video/")) return file.type;
  const ext = /\.([a-z0-9]+)$/i.exec(file?.name ?? "")?.[1].toLowerCase();
  return Object.hasOwn(VIDEO_TYPES, ext) ? VIDEO_TYPES[ext] : null;
}

export const isEditorVideoFile = file => Boolean(videoFileType(file));

export function isEditorModel3dFile(file) {
  return file?.type === "model/gltf-binary" || /\.glb$/i.test(file?.name ?? "");
}

export function isEditorImageFile(file) {
  return !!file?.type?.startsWith("image/") ||
    EDITOR_IMAGE_EXTENSIONS.some((ext) => file?.name?.toLowerCase().endsWith(`.${ext}`));
}

export async function importPickedEditorFile(engine, file, { point, openDocument, importMedia, importModel3d }) {
  if (/\.psd$/i.test(file.name ?? "")) return openDocument(file);
  if (isEditorVideoFile(file)) return importMedia(file);
  if (isEditorModel3dFile(file) && importModel3d) return importModel3d(file);
  if (!isEditorImageFile(file)) throw new TypeError("editor.media.unsupportedFile");
  if (file.type === "image/svg+xml" || /\.svg$/i.test(file.name ?? "")) {
    try {
      return await engine.insertSvg(await file.text(), point);
    } catch {
      // Match drop behavior: fall back to the image decoder for malformed SVG.
    }
  }
  return engine.insertImage(file, point);
}

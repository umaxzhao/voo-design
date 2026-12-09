/** Normalize an engine PNG export to a data URL string. */
export function normalizeExportDataUrl(raw) {
  if (typeof raw === "string") return raw;
  if (typeof raw?.dataUrl === "string") return raw.dataUrl;
  if (typeof raw?.url === "string") return raw.url;
  return "";
}

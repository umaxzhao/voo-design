/** Maps a save failure to the message the editor shows. */
const MISSING = /ENOENT|no such file|not found/i;
const READ_ONLY = /EACCES|EPERM|EROFS|read.?only|permission denied|not.?allowed|not permitted/i;

export function classifySaveError(error) {
  const text = [
    error?.code,
    error?.name,
    error?.message,
    typeof error === "string" ? error : "",
  ].filter(Boolean).join(" ");
  if (MISSING.test(text)) return "editor.saveMissing";
  if (READ_ONLY.test(text)) return "editor.saveReadOnly";
  return "editor.saveFailed";
}

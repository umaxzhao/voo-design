/**
 * Keyboard model of the agent composer, kept pure so it can be unit tested:
 * Enter sends, Shift+Enter inserts a newline, Escape cancels a running turn
 * (or closes the panel when idle), Cmd/Ctrl+K focuses the composer.
 *
 * A live IME composition owns every key: Enter confirms a candidate, Escape
 * cancels the composition and arrows pick one, so none of them may send,
 * cancel a turn, close the panel, steal focus or recall history. The flag is
 * forwarded by the wiring from isComposingEvent, like the rename field and
 * the layers tree.
 */
export function composerKeyAction({
  key,
  shiftKey = false,
  metaKey = false,
  ctrlKey = false,
  altKey = false,
  isComposing = false,
  busy = false,
} = {}) {
  if (isComposing && key !== "Enter") return "none";
  if (key === "Escape") return busy ? "cancel" : "close";
  if ((metaKey || ctrlKey) && !altKey && !shiftKey && String(key).toLowerCase() === "k") return "focus";
  if (key === "Enter") {
    if (shiftKey) return "newline";
    return isComposing ? "none" : "send";
  }
  return "none";
}

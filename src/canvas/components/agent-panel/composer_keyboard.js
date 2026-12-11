/**
 * Keyboard model of the agent composer, kept pure so it can be unit tested:
 * Enter sends, Shift+Enter inserts a newline, Escape cancels a running turn
 * (or closes the panel when idle), Cmd/Ctrl+K focuses the composer.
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
  if (key === "Escape") return busy ? "cancel" : "close";
  if ((metaKey || ctrlKey) && !altKey && !shiftKey && String(key).toLowerCase() === "k") return "focus";
  if (key === "Enter") {
    if (shiftKey) return "newline";
    return isComposing ? "none" : "send";
  }
  return "none";
}

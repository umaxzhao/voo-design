/**
 * Draft recovery for a failed agent turn.
 *
 * The composer is cleared when a prompt is sent, so a network failure would
 * otherwise lose what the user wrote. Only restore when the composer is still
 * empty: anything typed after sending is newer and must win.
 */
export function restoreDraft(current, failedText) {
  if (current && current.trim()) return current;
  return failedText || "";
}

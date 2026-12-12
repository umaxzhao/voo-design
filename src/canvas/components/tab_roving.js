/**
 * Roving index for a tablist: arrow keys move one tab (wrapping), Home and
 * End jump to the ends. Returns null for any other key, so the caller keeps
 * the browser's own handling.
 */
export function nextTabIndex(key, index, count) {
  if (count === 0) return null;
  if (key === "ArrowRight") return (index + 1) % count;
  if (key === "ArrowLeft") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

/** Selects an element's text content so it can be copied manually. */
export function selectTextContent(element) {
  if (!element || typeof window === "undefined" || !window.getSelection) return false;
  try {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return selection.toString().length > 0;
  } catch {
    return false;
  }
}

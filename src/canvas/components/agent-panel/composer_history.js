/**
 * Prompt recall for the agent composer: Up at the start of the input walks
 * older user prompts, Down at the end walks back and finally restores the
 * draft that was in the composer before the first Up.
 */

/**
 * Which recall (if any) an arrow key should trigger, or null. A composing IME
 * uses the arrows to pick a candidate, so recall stands down until the text is
 * committed (the composer forwards isComposingEvent).
 */
export function promptRecallAction({
  key,
  selectionStart = 0,
  selectionEnd = 0,
  valueLength = 0,
  menuOpen = false,
  isComposing = false,
} = {}) {
  if (menuOpen || isComposing) return null;
  if (key === "ArrowUp" && selectionStart === 0 && selectionEnd === 0) return "older";
  if (key === "ArrowDown" && selectionStart === valueLength && selectionEnd === valueLength) return "newer";
  return null;
}

/** Next history cursor and composer value; `value: null` means "leave it". */
export function recallPrompt({ history = [], index = -1, draft = "", direction } = {}) {
  if (direction === "older") {
    if (!history.length) return { index, value: null, draft };
    const nextIndex = index === -1 ? history.length - 1 : Math.max(0, index - 1);
    return { index: nextIndex, value: history[nextIndex], draft };
  }
  if (direction === "newer") {
    if (index === -1) return { index, value: null, draft };
    if (index + 1 < history.length) return { index: index + 1, value: history[index + 1], draft };
    return { index: -1, value: draft, draft };
  }
  return { index, value: null, draft };
}

/** User prompts in the transcript, oldest first, consecutive duplicates collapsed. */
export function promptHistoryFromTranscript(transcript = []) {
  const prompts = [];
  for (const item of transcript) {
    if (item?.role !== "user") continue;
    const content = typeof item.content === "string" ? item.content : "";
    if (!content.trim()) continue;
    if (prompts[prompts.length - 1] === content) continue;
    prompts.push(content);
  }
  return prompts;
}

/**
 * Where a per-message retry starts: the last assistant reply, its user prompt,
 * and everything after that prompt so a failed retry can restore it.
 */
export function findRetryTarget(transcript = []) {
  let assistantIndex = -1;
  for (let index = transcript.length - 1; index >= 0; index -= 1) {
    const item = transcript[index];
    if (item?.kind === "tool") continue;
    if (item?.role === "assistant") {
      assistantIndex = index;
      break;
    }
    if (item?.role === "user") break;
  }
  if (assistantIndex === -1) return null;

  let userIndex = -1;
  for (let index = assistantIndex - 1; index >= 0; index -= 1) {
    const item = transcript[index];
    if (item?.kind === "tool") continue;
    if (item?.role === "user") {
      userIndex = index;
      break;
    }
  }
  if (userIndex === -1) return null;

  return {
    userIndex,
    assistantIndex,
    prompt: transcript[userIndex].content,
    previousAnswer: transcript[assistantIndex],
    tail: transcript.slice(userIndex + 1),
  };
}

/** Conversation history without the last user/assistant pair, ready to re-send. */
export function historyBeforeRetry(history = []) {
  const next = [...history];
  while (next.length && next[next.length - 1].role !== "user") next.pop();
  if (next.length && next[next.length - 1].role === "user") next.pop();
  return next;
}

/** Transcript truncated at the last prompt with that prompt's text replaced. */
export function promptEditState(transcript = [], text) {
  const target = findRetryTarget(transcript);
  const nextText = String(text ?? "").trim();
  if (!target || !nextText) return null;
  const edited = transcript
    .slice(0, target.userIndex + 1)
    .map((item, index) => (index === target.userIndex ? { ...item, content: nextText } : item));
  return { target, edited, text: nextText, restoreUser: transcript[target.userIndex] };
}

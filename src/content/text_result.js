import { codedError } from "./errors.js";

/** Plain assistant text from one web-chat turn, ignoring zero-width filler. */
export function textFromTurn(turn) {
  const raw = turn?.innerText ?? turn?.textContent ?? "";
  return String(raw).replace(/\u200b/g, "").trim();
}

/**
 * Waits for the newest assistant turn to settle, then returns its text.
 * `baselineTurns` is the count before the prompt was sent, so an older answer
 * can never be mistaken for the new one.
 */
export async function collectGeneratedText(adapter, {
  baselineTurns = 0,
  timeoutMs = 240000,
  settleMs = 1200,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
} = {}) {
  const deadline = now() + timeoutMs;
  let lastText = "";
  let stableSince = 0;
  while (now() < deadline) {
    const turns = adapter?.getAssistantTurns?.() ?? [];
    const turn = turns.at(-1);
    const text = turns.length > baselineTurns ? textFromTurn(turn) : "";
    if (!text || adapter?.isBusy?.()) {
      lastText = "";
    } else if (text !== lastText) {
      lastText = text;
      stableSince = now();
    } else if (now() - stableSince >= settleMs) {
      return { text };
    }
    await sleep(250);
  }
  throw codedError("noText");
}

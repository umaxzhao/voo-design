/**
 * Composer drafts per Design Bot, kept in localStorage so closing the tab
 * does not lose unsent text. Clearing a draft happens when the prompt is sent.
 */
const DRAFT_PREFIX = "voo.agent.composerDraft.";

function storage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function readComposerDraft(botId) {
  if (!botId) return "";
  try {
    return storage()?.getItem(DRAFT_PREFIX + botId) ?? "";
  } catch {
    return "";
  }
}

export function saveComposerDraft(botId, text) {
  if (!botId) return;
  try {
    if (text && String(text).trim()) storage()?.setItem(DRAFT_PREFIX + botId, String(text));
    else storage()?.removeItem(DRAFT_PREFIX + botId);
  } catch {
    // A denied storage area only costs draft recovery.
  }
}

export function clearComposerDraft(botId) {
  saveComposerDraft(botId, "");
}

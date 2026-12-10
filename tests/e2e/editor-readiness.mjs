/** The editor is ready only once the same instance survives two checks. */
export function isEditorReady({ editorToken, activeDocumentId, previousToken = null }) {
  if (!editorToken || !activeDocumentId) return { ready: false, nextPrevious: null };
  if (previousToken !== editorToken) return { ready: false, nextPrevious: editorToken };
  return { ready: true, nextPrevious: editorToken };
}

/** Polls the page instead of sleeping for a fixed startup budget. */
export async function waitForStableEditor(page, { timeoutMs = 90_000, pollMs = 50 } = {}) {
  let previous = null;
  let last = null;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let state;
    try {
      state = await page.evaluate(() => {
        const editor = window.__vooEditor ?? null;
        if (editor && !editor.__readyToken) {
          editor.__readyToken = globalThis.crypto?.randomUUID?.() ?? `e_${Math.random().toString(36).slice(2)}`;
        }
        return {
          editorToken: editor?.__readyToken ?? null,
          activeDocumentId: window.__vooStore?.activeDocumentId ?? null,
        };
      });
    } catch {
      // A navigation/HMR reload replaces the execution context; start over.
      previous = null;
      await new Promise((resolve) => setTimeout(resolve, pollMs));
      continue;
    }
    last = state;
    const next = isEditorReady({ ...state, previousToken: previous });
    previous = next.nextPrevious;
    if (next.ready) return;
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  throw new Error(`editor-not-ready: ${JSON.stringify(last)}`);
}

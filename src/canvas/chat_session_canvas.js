import { openRecentItem } from "./components/welcome_dashboard/open_recent.js";

export async function connectChatCanvas(session, store, signal) {
  if (signal.aborted) return;
  const name = `VOO-${session}.voo`;
  const restored = await openRecentItem({ name });
  if (signal.aborted) return;
  if (!restored.ok) {
    if (restored.key !== "welcome.recent.draftMissing") throw new Error(restored.reason || restored.key);
    store.getState().newVooProject({ label: name });
  }
  const documentId = store.getState().activeDocumentId;
  const origin = location.ancestorOrigins[0];
  const key = "voo.chatImages." + session;
  const seen = new Set(restored.ok ? JSON.parse(localStorage.getItem(key) || "[]") : []);
  let busy = false;
  function current() {
    return !signal.aborted && store.getState().activeDocumentId === documentId;
  }
  async function receive({ source, origin: sender, data }) {
    if (source !== parent || sender !== origin || data?.type !== "voo-session-image" ||
        data.session !== session || busy || !current() ||
        !/^data:image\/(?:png|jpeg|webp|gif|avif);base64,/i.test(data.dataUrl)) return;
    const acknowledge = () => parent.postMessage({ type: "voo-session-ack", session, token: data.token }, origin);
    busy = true;
    try {
      const blob = await (await fetch(data.dataUrl)).blob();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())),
        byte => byte.toString(16).padStart(2, "0")).join("");
      const engine = window.__vooEditor;
      if (!current() || !engine) return;
      if (seen.has(hash)) { acknowledge(); return; }
      const prepared = await engine.prepareImageInsertion(blob);
      if (!current() || engine !== window.__vooEditor) return;
      const doc = engine.getDocument();
      const scale = Math.min(1, doc.width * 0.8 / prepared.bitmap.width, doc.height * 0.8 / prepared.bitmap.height);
      const bottom = doc.nodes.filter(node => node.kind === "image").reduce((y, node) => Math.max(y, node.y + node.height + 24), 24);
      const width = prepared.bitmap.width * scale;
      const height = prepared.bitmap.height * scale;
      engine.insertPreparedImages([{ prepared, point: { x: 24 + width / 2, y: bottom + height / 2 }, patch: { width, height, x: 24, y: bottom } }], "editor.layer.add", { selectInserted: false });
      seen.add(hash);
      localStorage.setItem(key, JSON.stringify([...seen]));
      acknowledge();
    } finally { busy = false; }
  }
  window.addEventListener("message", receive, { signal });
  const timer = setInterval(() => {
    if (current() && !busy && window.__vooEditor) parent.postMessage({ type: "voo-session-pull", session }, origin);
  }, 700);
  signal.addEventListener("abort", () => clearInterval(timer), { once: true });
}

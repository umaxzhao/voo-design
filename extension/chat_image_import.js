import { DESKTOP_EDITOR_PORT } from "../src/shared/messages.js";
import { platformFromUrl, waitForTabLoad } from "../src/content/platform_router.js";

const HOSTED_EDITOR = "https://voo.run/editor/";
const LOCAL_EDITOR = `http://127.0.0.1:${DESKTOP_EDITOR_PORT}/`;
const MAX_DATA_URL_LENGTH = 32 * 1024 * 1024;
const RASTER_DATA_URL = /^data:image\/(png|jpe?g|webp|gif|avif|bmp);base64,/i;

function editorUrl(url) {
  try {
    const address = new URL(url);
    if (address.origin === new URL(LOCAL_EDITOR).origin && address.pathname === "/") return LOCAL_EDITOR;
    if (address.origin === "https://voo.run" && /^\/editor(?:\/|$)/.test(address.pathname)) return HOSTED_EDITOR;
  } catch {
    return null;
  }
  return null;
}

// Chrome serializes this function into the top-level editor document.
async function insertIntoEditor(target, dataUrl, name, waitMs) {
  const locationMatches = () => location.origin === new URL(target).origin &&
    (target.endsWith("/editor/") ? /^\/editor(?:\/|$)/.test(location.pathname) : location.pathname === "/");
  const deadline = Date.now() + waitMs;
  while (locationMatches()) {
    const editor = window.__vooEditor;
    if (editor?.insertImage) {
      const comma = dataUrl.indexOf(",");
      const type = dataUrl.slice(5, dataUrl.indexOf(";"));
      const binary = atob(dataUrl.slice(comma + 1));
      const bytes = Uint8Array.from(binary, (byte) => byte.charCodeAt(0));
      const layer = await editor.insertImage(new File([bytes], name, { type }));
      return layer?.id ? "inserted" : "import_failed";
    }
    if (Date.now() >= deadline) return "editor_not_ready";
    await new Promise((resolve) => setTimeout(resolve, 75));
  }
  return "editor_changed";
}

export async function importChatImage({ tabs, scripting, windows }, sender, message, resolvePreferredUrl) {
  const { dataUrl } = message;
  if (sender.frameId !== 0 || sender.tab?.id == null || !sender.url?.startsWith("https://") || !platformFromUrl(sender.url) ||
      typeof dataUrl !== "string" || dataUrl.length > MAX_DATA_URL_LENGTH || !RASTER_DATA_URL.test(dataUrl)) {
    return { ok: false, error: "invalid_image_import" };
  }
  const name = typeof message.name === "string" && message.name.trim() ? message.name.trim().slice(0, 120) : "Generated image";
  const existing = (await tabs.query({})).filter((tab) => tab.id != null && editorUrl(tab.url))
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];

  const insert = async (tab, target, timeout) => {
    await waitForTabLoad(tabs, tab.id);
    const [result] = await scripting.executeScript({
      target: { tabId: tab.id },
      world: "MAIN",
      func: insertIntoEditor,
      args: [target, dataUrl, name, timeout],
    });
    if (result?.result !== "inserted") return result?.result || "import_failed";
    // The insert has committed. A focus failure must never invite a duplicate retry.
    await tabs.update(tab.id, { active: true }).catch(() => {});
    if (tab.windowId != null && windows?.update) {
      await windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
    return "inserted";
  };

  if (existing) {
    const result = await insert(existing, editorUrl(existing.url), 1600);
    if (result !== "editor_not_ready") return result === "inserted" ? { ok: true } : { ok: false, error: result };
  }
  const target = editorUrl(existing?.url) || editorUrl(await resolvePreferredUrl()) || HOSTED_EDITOR;
  const newEditor = new URL(target);
  newEditor.searchParams.set("harness", "1");
  const tab = await tabs.create({ url: newEditor.href });
  const result = await insert(tab, target, 15000);
  return result === "inserted" ? { ok: true } : { ok: false, error: result };
}

import { BG, DESKTOP_EDITOR_PORT } from "../src/shared/messages.js";

const hostedUrl = "https://voo.run/editor/";
const localUrl = `http://127.0.0.1:${DESKTOP_EDITOR_PORT}/`;

const reply = await chrome.runtime.sendMessage({ type: BG.CANVAS_PANEL_URL }).catch(() => null);
const url = new URL(reply?.url === localUrl ? localUrl : hostedUrl);
url.searchParams.set("embed", "1");
const frame = document.querySelector("iframe");
const session = new URL(location.href).searchParams.get("session");
if (/^(chatgpt|gemini)-[a-zA-Z0-9_-]{1,180}$/.test(session ?? "")) {
  const parentOrigin = location.ancestorOrigins[0];
  url.searchParams.set("chatSession", session);
  window.addEventListener("message", (event) => {
    if (event.data?.session !== session) return;
    if (event.source === frame.contentWindow && event.origin === url.origin && ["voo-session-pull", "voo-session-ack"].includes(event.data.type)) {
      parent.postMessage({ type: event.data.type, session, token: event.data.token }, parentOrigin);
    } else if (event.source === parent && event.origin === parentOrigin && event.data.type === "voo-session-image") {
      frame.contentWindow.postMessage(event.data, url.origin);
    }
  });
}
frame.src = url.href;

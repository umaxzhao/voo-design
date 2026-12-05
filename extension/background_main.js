/**
 * Service worker:
 *  1. Dials the VOO Design Desktop App loopback WebSocket (`ws://127.0.0.1:17632`)
 *     and routes ChatGPT / Gemini image-generation jobs to signed-in tabs.
 *  2. Handles Pinterest one-click "To VOO" image imports and sends them straight
 *     to the Desktop App (or active VOO Design tab).
 *  3. Clicking the extension icon opens the local Desktop App URL
 *     (`http://127.0.0.1:17633/`) whenever the local app is installed & running
 *     so Chrome and the Desktop App share the exact same projects & settings;
 *     falls back to `https://voo.run/editor/` when the local app is not running.
 */

import {
  BG,
  DESKTOP_EDITOR_PORT,
  DESKTOP_LINK_PORT,
  EVENTS,
  LINK,
} from "../src/shared/messages.js";
import { handleLinkFrame, relayJobProgress } from "../src/content/desktop_link.js";
import { ensurePlatformTab, routePlatformJob } from "../src/content/platform_router.js";

const PING_MS = 20000;
const RETRY_MS = 4000;
const LOCAL_APP_ORIGIN = `http://127.0.0.1:${DESKTOP_EDITOR_PORT}`;
const REMOTE_APP_URL = "https://voo.run/editor/";

let socket = null;
let pingTimer = null;
let retryTimer = null;

function send(message) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(message));
  return true;
}

async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const size = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += size) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + size));
  }
  return `data:${blob.type || "image/png"};base64,${btoa(binary)}`;
}

async function fetchImageAsDataUrl(url, fallbackUrl = "") {
  const candidates = [url, fallbackUrl].filter(Boolean);
  let lastError = null;
  for (const candidate of candidates) {
    try {
      const response = await fetch(candidate);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      if (!blob || blob.size === 0) throw new Error("empty_image");
      return await blobToDataUrl(blob);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error("fetch_failed");
}

/** Check whether the local VOO Design Desktop App HTTP bridge is running. */
export async function probeLocalDesktopApp(fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 450);
  try {
    const response = await fetchImpl(`${LOCAL_APP_ORIGIN}/api/desktop/health`, {
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (data?.ok && data?.appUrl) return data.appUrl;
    return `${LOCAL_APP_ORIGIN}/`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Resolve the VOO Design URL to open: local Desktop App URL if running, else web. */
export async function resolvePreferredVooUrl(fetchImpl = fetch) {
  const localUrl = await probeLocalDesktopApp(fetchImpl);
  return localUrl || REMOTE_APP_URL;
}

/** Focus an existing VOO Design tab for the target URL, or open a new tab. */
async function openOrFocusVooTab(targetUrl) {
  const tabs = await chrome.tabs.query({});
  const isLocalTarget = targetUrl.startsWith(LOCAL_APP_ORIGIN);
  const existing = tabs.find((tab) => {
    const u = tab.url || "";
    return isLocalTarget ? u.startsWith(LOCAL_APP_ORIGIN) : u.startsWith(REMOTE_APP_URL);
  });
  if (existing?.id != null) {
    await chrome.tabs.update(existing.id, { active: true });
    if (existing.windowId != null) {
      await chrome.windows?.update?.(existing.windowId, { focused: true }).catch?.(() => {});
    }
    return existing;
  }
  return await chrome.tabs.create({ url: targetUrl });
}

function connect() {
  if (socket && socket.readyState <= WebSocket.OPEN) return;
  try {
    socket = new WebSocket(`ws://127.0.0.1:${DESKTOP_LINK_PORT}/`);
  } catch {
    scheduleRetry();
    return;
  }
  socket.addEventListener("open", () => {
    clearInterval(pingTimer);
    pingTimer = setInterval(() => send({ type: LINK.PING }), PING_MS);
  });
  socket.addEventListener("message", (event) => {
    let frame;
    try {
      frame = JSON.parse(event.data);
    } catch {
      return;
    }
    handleLinkFrame(frame, {
      send,
      openPlatform: (platform) => ensurePlatformTab(chrome.tabs, platform),
      routeJob: (job) => routePlatformJob(job, chrome.tabs),
    });
  });
  const drop = () => {
    clearInterval(pingTimer);
    socket = null;
    scheduleRetry();
  };
  socket.addEventListener("close", drop);
  socket.addEventListener("error", drop);
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    connect();
  }, RETRY_MS);
}

async function handlePinterestImport(message) {
  const dataUrl = await fetchImageAsDataUrl(message.url, message.fallbackUrl);
  const payload = {
    dataUrl,
    name: message.name || "Pinterest Image",
    sourceUrl: message.sourceUrl || "",
  };

  // Prefer delivering to the local Desktop App (which serves http://127.0.0.1:17633/
  // and broadcasts to both the native app window and any Chrome tab on that URL).
  const localUrl = await probeLocalDesktopApp();
  if (localUrl) {
    const resp = await fetch(`${LOCAL_APP_ORIGIN}/api/import-image`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (resp.ok) {
      const result = await resp.json().catch(() => ({}));
      if (!result?.clients) {
        await openOrFocusVooTab(localUrl);
      }
      return { ok: true, target: "localApp" };
    }
  }

  // Fallback: relay via WebSocket if linked
  if (send({ type: LINK.RELAY, name: EVENTS.IMPORT_IMAGE, payload })) {
    return { ok: true, target: "wsLink" };
  }

  // Last fallback: open hosted editor
  await openOrFocusVooTab(REMOTE_APP_URL);
  return { ok: true, target: "web" };
}

globalThis.chrome?.action?.onClicked?.addListener(async () => {
  const targetUrl = await resolvePreferredVooUrl();
  await openOrFocusVooTab(targetUrl);
});

globalThis.chrome?.runtime?.onMessage?.addListener((message, _sender, sendResponse) => {
  if (message?.type === BG.FETCH_AS_DATA_URL) {
    (async () => {
      try {
        const dataUrl = await fetchImageAsDataUrl(message.url, message.fallbackUrl);
        sendResponse({ ok: true, dataUrl });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "fetch_failed" });
      }
    })();
    return true;
  }
  if (message?.type === BG.IMPORT_PINTEREST_IMAGE) {
    (async () => {
      try {
        const result = await handlePinterestImport(message);
        sendResponse(result);
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || "import_failed" });
      }
    })();
    return true;
  }
  if (message?.type === BG.PLATFORM_JOB_DONE || message?.type === EVENTS.RUN_PROGRESS) {
    relayJobProgress(send, message);
  }
  return undefined;
});

if (typeof globalThis.chrome !== "undefined" && typeof WebSocket !== "undefined") {
  connect();
}

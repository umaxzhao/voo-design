/**
 * Unified Local Desktop Bridge for Tauri Desktop App & Chrome on http://127.0.0.1:17633/.
 *
 * Bridges:
 *  - `window.vooDesktop.webImageGenerate / webImageCancel / onWebImageProgress`
 *    (ChatGPT / Gemini image generation via signed-in Chrome extension)
 *  - Pinterest one-click "To VOO" image import (`canvas.importImage`) directly
 *    onto the active editor canvas (`window.__vooEditor`)
 *  - Shared `localStorage` settings sync via `http://127.0.0.1:17633/api/shared-state/settings`
 *    so Desktop App and Chrome share identical configuration.
 */

import { DESKTOP_EDITOR_PORT, EVENTS } from "./messages.js";

const BRIDGE_BASE = `http://127.0.0.1:${DESKTOP_EDITOR_PORT}`;
const CLIENT_ID = `client-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function isLocalDesktopContext() {
  if (typeof window === "undefined") return false;
  if (window.__TAURI_INTERNALS__) return true;
  const host = window.location?.hostname || "";
  const port = String(window.location?.port || "");
  if ((host === "127.0.0.1" || host === "localhost") && port === String(DESKTOP_EDITOR_PORT)) {
    return true;
  }
  return false;
}

async function insertImportedImageIntoActiveCanvas(payload) {
  if (!payload?.dataUrl) return false;
  const editor = typeof window !== "undefined" ? window.__vooEditor : null;
  if (!editor) return false;
  try {
    if (
      typeof editor.prepareImageInsertion === "function" &&
      typeof editor.insertPreparedImages === "function"
    ) {
      const prepared = await editor.prepareImageInsertion(payload.dataUrl, {
        name: payload.name || "Pinterest Image",
      });
      if (prepared) {
        editor.insertPreparedImages([prepared]);
        return true;
      }
    }
    if (typeof editor.insertImage === "function") {
      await editor.insertImage(payload.dataUrl, {
        name: payload.name || "Pinterest Image",
      });
      return true;
    }
  } catch (err) {
    console.warn("[local-desktop-bridge] Failed to insert imported image:", err);
  }
  return false;
}

export function installLocalDesktopBridge() {
  if (!isLocalDesktopContext()) return false;
  if (window.__vooLocalDesktopBridgeInstalled) return false;
  window.__vooLocalDesktopBridgeInstalled = true;

  const progressListeners = new Set();
  const importListeners = new Set();
  let eventSource = null;
  let applyingRemoteSettings = false;
  let pendingSettingsPatch = {};
  let settingsFlushTimer = null;

  const deliverImport = async (payload) => {
    if (!payload?.dataUrl) return;
    window.dispatchEvent(new CustomEvent("voo:import-image", { detail: payload }));
    for (const listener of importListeners) {
      try {
        listener(payload);
      } catch {
        // ignore
      }
    }
    const inserted = await insertImportedImageIntoActiveCanvas(payload);
    if (!inserted) {
      // Retry briefly if the editor canvas is still mounting
      setTimeout(() => {
        void insertImportedImageIntoActiveCanvas(payload);
      }, 800);
    }
  };

  const pullSharedSettings = async () => {
    try {
      const resp = await fetch(`${BRIDGE_BASE}/api/shared-state/settings`);
      if (!resp.ok) return;
      const data = await resp.json();
      if (!data?.entries || typeof data.entries !== "object") return;
      applyingRemoteSettings = true;
      try {
        for (const [k, v] of Object.entries(data.entries)) {
          if (typeof v === "string" && localStorage.getItem(k) !== v) {
            localStorage.setItem(k, v);
          }
        }
      } finally {
        applyingRemoteSettings = false;
      }
    } catch {
      // Bridge may still be starting up
    }
  };

  const flushSharedSettings = async () => {
    settingsFlushTimer = null;
    const entries = pendingSettingsPatch;
    pendingSettingsPatch = {};
    if (Object.keys(entries).length === 0) return;
    try {
      await fetch(`${BRIDGE_BASE}/api/shared-state/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries, sourceId: CLIENT_ID }),
      });
    } catch {
      // ignore if bridge offline
    }
  };

  const queueSettingWrite = (key, value) => {
    if (applyingRemoteSettings || !key) return;
    pendingSettingsPatch[key] = value;
    if (!settingsFlushTimer) {
      settingsFlushTimer = setTimeout(() => {
        void flushSharedSettings();
      }, 300);
    }
  };

  // Mirror localStorage writes to shared local settings file so Tauri & Chrome stay in sync.
  try {
    const origSetItem = Storage.prototype.setItem;
    const origRemoveItem = Storage.prototype.removeItem;
    Storage.prototype.setItem = function patchedSetItem(key, value) {
      origSetItem.call(this, key, value);
      if (this === window.localStorage) {
        queueSettingWrite(String(key), String(value));
      }
    };
    Storage.prototype.removeItem = function patchedRemoveItem(key) {
      origRemoveItem.call(this, key);
      if (this === window.localStorage) {
        queueSettingWrite(String(key), null);
      }
    };
  } catch {
    // ignore in restricted storage environments
  }

  const consumePendingImport = async () => {
    try {
      const resp = await fetch(`${BRIDGE_BASE}/api/pending-import`);
      if (!resp.ok) return;
      const data = await resp.json();
      if (data?.item?.dataUrl) {
        await deliverImport(data.item);
      }
    } catch {
      // ignore
    }
  };

  const connectEvents = () => {
    if (typeof EventSource === "undefined") return;
    try {
      eventSource = new EventSource(`${BRIDGE_BASE}/api/desktop/events`);
      eventSource.addEventListener("webImage:progress", (event) => {
        try {
          const payload = JSON.parse(event.data);
          for (const listener of progressListeners) listener(payload);
        } catch {
          // ignore
        }
      });
      eventSource.addEventListener(EVENTS.IMPORT_IMAGE, (event) => {
        try {
          const payload = JSON.parse(event.data);
          void deliverImport(payload);
        } catch {
          // ignore
        }
      });
      eventSource.addEventListener("sharedState:settings", (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload?.sourceId && payload.sourceId === CLIENT_ID) return;
          void pullSharedSettings();
        } catch {
          // ignore
        }
      });
    } catch {
      // ignore
    }
  };

  // Expose webImage & import methods on window.vooDesktop (without overwriting Electron preload).
  if (!window.vooDesktop) {
    window.vooDesktop = {
      isLocalWebBridge: true,
    };
  }
  if (typeof window.vooDesktop.webImageGenerate !== "function") {
    window.vooDesktop.webImageGenerate = async (args = {}) => {
      const resp = await fetch(`${BRIDGE_BASE}/api/web-image/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
      return resp.json();
    };
  }
  if (typeof window.vooDesktop.webImageCancel !== "function") {
    window.vooDesktop.webImageCancel = async (jobId) => {
      const resp = await fetch(`${BRIDGE_BASE}/api/web-image/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
      });
      return resp.json();
    };
  }
  if (typeof window.vooDesktop.onWebImageProgress !== "function") {
    window.vooDesktop.onWebImageProgress = (handler) => {
      if (typeof handler !== "function") return () => {};
      progressListeners.add(handler);
      return () => progressListeners.delete(handler);
    };
  }
  if (typeof window.vooDesktop.onImportImage !== "function") {
    window.vooDesktop.onImportImage = (handler) => {
      if (typeof handler !== "function") return () => {};
      importListeners.add(handler);
      return () => importListeners.delete(handler);
    };
  }

  void pullSharedSettings();
  void consumePendingImport();
  connectEvents();

  return true;
}

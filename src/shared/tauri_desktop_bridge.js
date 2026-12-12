/**
 * Lightweight Tauri 2 desktop bridge shim.
 *
 * When running inside the Tauri 2 native shell (`window.__TAURI_INTERNALS__`)
 * without Electron's preload, exposes the compatible `window.vooDesktop` and
 * `window.electronAPI` surfaces backed by Rust Tauri commands so Local Engine
 * lifecycle, native CLI detection, file dialogs/IO, and macOS window controls
 * work identically to Electron.
 */

import { createTauriLocalCli } from './tauri_local_cli.js';

function tauriInvoke(cmd, args = {}, options) {
  return window.__TAURI_INTERNALS__.invoke(cmd, args, options);
}

function detectPlatform() {
  const ua = typeof navigator !== "undefined" ? `${navigator.platform || ""} ${navigator.userAgent || ""}` : "";
  if (/Mac/i.test(ua)) return "darwin";
  if (/Win/i.test(ua)) return "win32";
  return "linux";
}

export function installTauriDesktopBridge() {
  if (typeof window === "undefined") return false;
  if (!window.__TAURI_INTERNALS__) return false;
  if (window.vooDesktop && window.electronAPI) return false;

  const platform = detectPlatform();
  const workspaceListeners = new Set();
  const emitWorkspaceChanged = (type, extra = {}) => {
    const event = { type, ...extra, at: Date.now() };
    for (const cb of workspaceListeners) {
      try {
        cb(event);
      } catch {
        // ignore subscriber errors
      }
    }
  };
  const toByteArray = (bytes) => {
    if (bytes instanceof Uint8Array) return Array.from(bytes);
    if (bytes instanceof ArrayBuffer) return Array.from(new Uint8Array(bytes));
    if (ArrayBuffer.isView(bytes)) {
      return Array.from(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    }
    if (typeof bytes === "string") {
      return Array.from(new TextEncoder().encode(bytes));
    }
    return Array.isArray(bytes) ? bytes : [];
  };

  let setLocalEngineStorageDir = null;

  const workspaceBridge = {
    getDefaultDirectory: () => tauriInvoke("workspace_get_default_directory"),
    getConfig: () => tauriInvoke("workspace_get_config"),
    chooseDirectory: async () => {
      const path = await tauriInvoke("pick_directory", {
        options: { prompt: "Choose VOO projects folder" },
      });
      return path ? { ok: true, path, canceled: false } : { ok: false, canceled: true };
    },
    setDirectory: async (dirPath) => {
      const res = await tauriInvoke("workspace_set_directory", { dirPath });
      if (res?.ok) {
        if (res.modelsDirExists && res.modelsDir && setLocalEngineStorageDir) {
          void setLocalEngineStorageDir(res.modelsDir).catch(() => {});
        }
        emitWorkspaceChanged("directory-changed", { path: res.path });
      }
      return res;
    },
    scanFiles: () => tauriInvoke("workspace_scan_files"),
    listFolders: () => tauriInvoke("workspace_list_folders"),
    createFolder: async (name) => {
      const res = await tauriInvoke("workspace_create_folder", { name });
      if (res?.ok) emitWorkspaceChanged("folder-created", { name });
      return res;
    },
    deleteFolder: async (name) => {
      const res = await tauriInvoke("workspace_delete_folder", { name });
      if (res?.ok) emitWorkspaceChanged("folder-deleted", { name });
      return res;
    },
    moveToFolder: async (filePath, folderName) => {
      const res = await tauriInvoke("workspace_move_to_folder", {
        filePath,
        folderName: folderName ?? null,
      });
      if (res?.ok) emitWorkspaceChanged("file-moved", { filePath, folderName });
      return res;
    },
    readFileBytes: async (filePath) => {
      const res = await tauriInvoke("workspace_read_file_bytes", { filePath });
      if (res instanceof ArrayBuffer || ArrayBuffer.isView(res)) {
        return { ok: true, bytes: new Uint8Array(res) };
      }
      if (res?.ok && Array.isArray(res.bytes)) {
        return { ...res, bytes: new Uint8Array(res.bytes) };
      }
      return res;
    },
    writeFileBytes: async (name, bytes, options = {}) => {
      const res = await tauriInvoke("workspace_write_file_bytes", {
        name,
        bytes: toByteArray(bytes),
        options: {
          overwrite: Boolean(options?.overwrite),
          folder: options?.folder ?? null,
        },
      });
      if (res?.ok) emitWorkspaceChanged("file-written", { path: res.file?.path });
      return res;
    },
    renameFile: async (filePath, newName) => {
      const res = await tauriInvoke("workspace_rename_file", { filePath, newName });
      if (res?.ok) emitWorkspaceChanged("file-renamed", { filePath, newPath: res.newPath });
      return res;
    },
    moveToTrash: async (filePath) => {
      const res = await tauriInvoke("workspace_move_to_trash", { filePath });
      if (res?.ok) emitWorkspaceChanged("file-trashed", { filePath });
      return res;
    },
    restoreFromTrash: async (filePath) => {
      const res = await tauriInvoke("workspace_restore_from_trash", { filePath });
      if (res?.ok) emitWorkspaceChanged("file-restored", { filePath });
      return res;
    },
    deletePermanently: async (filePath) => {
      const res = await tauriInvoke("workspace_delete_permanently", { filePath });
      if (res?.ok) emitWorkspaceChanged("file-deleted", { filePath });
      return res;
    },
    emptyTrash: async () => {
      const res = await tauriInvoke("workspace_empty_trash");
      if (res?.ok) emitWorkspaceChanged("trash-emptied");
      return res;
    },
    revealInFinder: (filePath) => tauriInvoke("workspace_reveal_in_finder", { filePath: filePath || "" }),
    onChanged: (callback) => {
      if (typeof callback !== "function") return () => {};
      workspaceListeners.add(callback);
      return () => {
        workspaceListeners.delete(callback);
      };
    },
  };

  if (!window.vooDesktop) {
    const LOCAL_ENGINE_ENDPOINT = "http://127.0.0.1:1234";
    let cachedEngineToken = "";

    const ensureLocalEngineToken = async () => {
      if (cachedEngineToken) return cachedEngineToken;
      try {
        await tauriInvoke("local_engine_ensure_running").catch(() => {});
      } catch {
        // continue to handshake against already-running daemon
      }
      const res = await fetch(`${LOCAL_ENGINE_ENDPOINT}/auth/handshake`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Voo-Client": "tauri-desktop" },
        body: JSON.stringify({ client: "tauri-desktop" }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.ok && data?.token) {
        cachedEngineToken = data.token;
        return cachedEngineToken;
      }
      throw new Error(data?.error || "local_engine_handshake_failed");
    };

    const callRemoteServer = async (path, method = "GET", body = undefined) => {
      let token = await ensureLocalEngineToken();
      const doFetch = (authToken) =>
        fetch(`${LOCAL_ENGINE_ENDPOINT}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${authToken}`,
            ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        });
      let resp = await doFetch(token);
      if (resp.status === 401) {
        cachedEngineToken = "";
        token = await ensureLocalEngineToken();
        resp = await doFetch(token);
      }
      return resp.json();
    };

    setLocalEngineStorageDir = (modelsRoot) =>
      callRemoteServer("/models/storage", "POST", { modelsRoot });

    window.vooDesktop = {
      platform,
      isTauri: true,
      workspace: workspaceBridge,
      takePendingVooFiles: () => tauriInvoke("take_pending_voo_files"),
      version: async () => "1.0.0-beta.16",
      getHardwareInfo: () => tauriInvoke("get_hardware_info"),
      remoteServer: {
        status: () => callRemoteServer("/remote-server/status", "GET"),
        detectTransports: () => callRemoteServer("/remote-server/transports", "GET"),
        start: (options = {}) => callRemoteServer("/remote-server/start", "POST", options),
        stop: () => callRemoteServer("/remote-server/stop", "POST", {}),
        regeneratePair: () => callRemoteServer("/remote-server/regenerate-pair", "POST", {}),
        setCollabMeta: (meta = {}) => callRemoteServer("/remote-server/collab-meta", "POST", meta),
        pair: (options = {}) => callRemoteServer("/remote-server/pair", "POST", options),
        request: (request = {}) => callRemoteServer("/remote-server/request", "POST", request),
      },
      windowControls: {
        supported: platform === "linux",
        minimize: () => tauriInvoke("plugin:window|minimize"),
        // The command returns nothing, but useWindowControls only takes the
        // state from { maximized }; returning the raw result left the title bar
        // icon on its old label after every toggle.
        toggleMaximize: async () => {
          await tauriInvoke("plugin:window|toggle_maximize");
          return { maximized: Boolean(await tauriInvoke("plugin:window|is_maximized")) };
        },
        isMaximized: () => tauriInvoke("plugin:window|is_maximized"),
        close: () => tauriInvoke("plugin:window|close"),
        // The window manager maximizes without the buttons (double-click on a
        // drag region, a shortcut, tiling), and Tauri has no maximize event on
        // the JS side here, so the resize event is the only signal. Re-read the
        // state instead of inferring it from the size. A resize drag emits many
        // events and every read is an async IPC round trip, so only the newest
        // read may reach the handler: an older one resolving last would push a
        // stale state back onto the title bar.
        onMaximizedChange: (handler) => {
          let latestRead = 0;
          const onResize = () => {
            const read = ++latestRead;
            // The deferred call also turns a synchronous invoke failure into a
            // rejection instead of an exception inside the resize listener.
            Promise.resolve()
              .then(() => tauriInvoke("plugin:window|is_maximized"))
              .then((value) => {
                if (read === latestRead) handler(Boolean(value));
              })
              .catch(() => {});
          };
          window.addEventListener("resize", onResize);
          return () => window.removeEventListener("resize", onResize);
        },
      },
      localEngine: {
        status: () => tauriInvoke("local_engine_status"),
        ensureRunning: () => tauriInvoke("local_engine_ensure_running"),
        start: () => tauriInvoke("local_engine_ensure_running"),
        stop: () => tauriInvoke("local_engine_stop"),
        chooseStorageDir: async () => {
          const path = await tauriInvoke("pick_directory", {
            options: { prompt: "Choose VOO models directory" },
          });
          return path ? { ok: true, path, canceled: false } : { ok: false, canceled: true };
        },
        setStorageDir: (modelsRoot) => setLocalEngineStorageDir(modelsRoot),
      },
      mcpGateway: {
        status: () => tauriInvoke("mcp_gateway_request", { op: "status" }),
        setEnabled: (enabled) => tauriInvoke("mcp_gateway_request", { op: "setEnabled", arg: enabled }),
        setPort: (port) => tauriInvoke("mcp_gateway_request", { op: "setPort", arg: port }),
        setScope: (scope) => tauriInvoke("mcp_gateway_request", { op: "setScope", arg: scope }),
        rotateToken: () => tauriInvoke("mcp_gateway_request", { op: "rotateToken" }),
        clearAudit: () => tauriInvoke("mcp_gateway_request", { op: "clearAudit" }),
        exportAudit: () => tauriInvoke("mcp_gateway_request", { op: "exportAudit" }),
        checkCanvas: () => tauriInvoke("mcp_gateway_request", { op: "checkCanvas" }),
      },
      localCli: createTauriLocalCli(tauriInvoke, {
        checkAll: async () => {
          const raw = await tauriInvoke("cli_check_all");
          const map = raw?.results && typeof raw.results === "object" ? raw.results : raw || {};
          const normalizeEntry = (id, entry) => {
            const installed = Boolean(entry?.installed ?? entry?.available);
            const ready = Boolean(entry?.ready ?? (installed && entry?.authenticated !== false));
            const status =
              entry?.status ||
              (ready ? "ready" : installed ? "unauthenticated" : "not_installed");
            return {
              id,
              status,
              installed,
              authenticated: Boolean(entry?.authenticated ?? ready),
              ready,
              binPath: entry?.binPath ?? entry?.path ?? null,
              version: entry?.version ?? null,
            };
          };
          const out = {};
          for (const [id, entry] of Object.entries(map)) {
            if (entry && typeof entry === "object") {
              out[id] = normalizeEntry(id, entry);
            }
          }
          // Older Tauri binaries only probe codex/claude/gemini/kimi in cli_check_all.
          // Probe antigravity (agy) and deepseek-harness (dsh) via cli_check_status as fallback.
          if (!out.antigravity) {
            try {
              let agy = await tauriInvoke("cli_check_status", { cliId: "antigravity" });
              if (!agy?.installed) {
                agy = await tauriInvoke("cli_check_status", { cliId: "agy" });
              }
              out.antigravity = normalizeEntry("antigravity", agy);
            } catch {
              out.antigravity = normalizeEntry("antigravity", { installed: false });
            }
          }
          if (!out["deepseek-harness"]) {
            try {
              const dsh = await tauriInvoke("cli_check_status", { cliId: "dsh" });
              out["deepseek-harness"] = normalizeEntry("deepseek-harness", dsh);
            } catch {
              out["deepseek-harness"] = normalizeEntry("deepseek-harness", { installed: false });
            }
          }
          return out;
        },
        checkStatus: async (cliId) => {
          const id = String(cliId || "");
          const entry = await tauriInvoke("cli_check_status", { cliId: id });
          const installed = Boolean(entry?.installed ?? entry?.available);
          const ready = Boolean(entry?.ready ?? (installed && entry?.authenticated !== false));
          return {
            id,
            status: entry?.status || (ready ? "ready" : installed ? "unauthenticated" : "not_installed"),
            installed,
            authenticated: Boolean(entry?.authenticated ?? ready),
            ready,
            binPath: entry?.binPath ?? entry?.path ?? null,
            version: entry?.version ?? null,
          };
        },
      }),
    };
  }

  if (!window.electronAPI) {
    window.electronAPI = {
      isElectron: false,
      isTauri: true,
      platform,
      workspace: workspaceBridge,
      openFileDialog: async (options = {}) => {
        const filePath = await tauriInvoke("pick_open_file", {
          options: { prompt: options?.title || "Open file" },
        });
        if (!filePath) return null;
        const bytes = await tauriInvoke("read_file_bytes", { filePath });
        return { filePath, bytes: new Uint8Array(bytes) };
      },
      saveFileDialog: async (options = {}) => {
        const filePath = await tauriInvoke("pick_save_file", {
          options: { default_name: options?.defaultPath || "design.voo" },
        });
        if (!filePath) return null;
        if (options?.content !== undefined) {
          await tauriInvoke("write_file_text", {
            filePath,
            content: String(options.content),
          });
        }
        return filePath;
      },
      readFile: (filePath) => tauriInvoke("read_file_text", { filePath }),
      writeFile: (filePath, content) => tauriInvoke("write_file_text", { filePath, content: String(content ?? "") }),
      readFileBytes: async (filePath) => {
        const bytes = await tauriInvoke("read_file_bytes", { filePath });
        return new Uint8Array(bytes);
      },
      writeFileBytes: async (filePath, bytes, options = {}) => {
        const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        const chunkSize = options.chunkSize ?? 256 * 1024;
        const id = await tauriInvoke("write_start", { filePath: String(filePath) });
        try {
          for (let offset = 0; offset < data.length; offset += chunkSize) {
            if (options.signal?.aborted) throw Object.assign(new Error("write cancelled"), { code: "cancelled" });
            await tauriInvoke(
              "write_chunk",
              data.subarray(offset, offset + chunkSize),
              { headers: { "x-write-id": String(id) } },
            );
          }
          return await tauriInvoke("write_finish", { id });
        } catch (error) {
          await tauriInvoke("write_abort", { id }).catch(() => {});
          throw error;
        }
      },
      onMenuAction: () => () => {},
    };
    // The native File menu is hidden on Linux/Windows, so its accelerators are
    // not reliable. Deliver the same Save / Save As shortcuts from the WebView.
    if (typeof window.addEventListener !== "function") return true;
    window.addEventListener(
      "keydown",
      (event) => {
        if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
        const key = String(event.key || "").toLowerCase();
        let name = null;
        if (key === "s") name = event.shiftKey ? "voo:file-save-as" : "voo:file-save";
        else if (key === "o" && !event.shiftKey) name = "voo:file-open";
        if (!name) return;
        event.preventDefault();
        window.dispatchEvent(new CustomEvent(name));
      },
      true,
    );
  }

  return true;
}

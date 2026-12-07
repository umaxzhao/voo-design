/**
 * Lightweight Tauri 2 desktop bridge shim.
 *
 * When running inside the Tauri 2 native shell (`window.__TAURI_INTERNALS__`)
 * without Electron's preload, exposes the compatible `window.vooDesktop` and
 * `window.electronAPI` surfaces backed by Rust Tauri commands so Local Engine
 * lifecycle, native CLI detection, file dialogs/IO, and macOS window controls
 * work identically to Electron.
 */

function tauriInvoke(cmd, args = {}) {
  return window.__TAURI_INTERNALS__.invoke(cmd, args);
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

    window.vooDesktop = {
      platform,
      isTauri: true,
      takePendingVooFiles: () => tauriInvoke("take_pending_voo_files"),
      version: () => tauriInvoke("desktop_version"),
      ...(platform === "darwin" && {
        updates: {
          status: async () => ({ state: await tauriInvoke("desktop_update_status") }),
          quitAndInstall: () => tauriInvoke("install_desktop_update"),
          onStatus(listener) {
            let active = true;
            let pending = false;
            const poll = async () => {
              if (pending) return;
              pending = true;
              try {
                const state = await tauriInvoke("desktop_update_status");
                if (active) listener({ state });
              } catch {
                // Retry after the native bridge is available.
              } finally {
                pending = false;
              }
            };
            const timer = setInterval(poll, 3000);
            return () => { active = false; clearInterval(timer); };
          },
        },
      }),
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
        toggleMaximize: () => tauriInvoke("plugin:window|toggle_maximize"),
        isMaximized: () => tauriInvoke("plugin:window|is_maximized"),
        close: () => tauriInvoke("plugin:window|close"),
        onMaximizedChange: () => () => {},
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
        setStorageDir: async (modelsRoot) => {
          const resp = await fetch("http://127.0.0.1:1234/models/storage", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ modelsRoot }),
          });
          return resp.json();
        },
      },
      localCli: {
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
      },
    };
  }

  if (!window.electronAPI) {
    window.electronAPI = {
      isElectron: false,
      isTauri: true,
      platform,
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
      ...(platform === "darwin" && {
        revealProjectFile: (filePath) => tauriInvoke("reveal_project_file", { filePath }),
      }),
      readFile: (filePath) => tauriInvoke("read_file_text", { filePath }),
      writeFile: (filePath, content) => tauriInvoke("write_file_text", { filePath, content: String(content ?? "") }),
      readFileBytes: async (filePath) => {
        const bytes = await tauriInvoke("read_file_bytes", { filePath });
        return new Uint8Array(bytes);
      },
      writeFileBytes: (filePath, bytes) =>
        tauriInvoke("write_file_bytes", {
          filePath,
          bytes: Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)),
        }),
      onMenuAction: () => () => {},
    };
  }

  return true;
}

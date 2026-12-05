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
    window.vooDesktop = {
      platform,
      isTauri: true,
      version: async () => "1.0.0-beta.12",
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
        checkAll: () => tauriInvoke("cli_check_all"),
        checkStatus: (cliId) => tauriInvoke("cli_check_status", { cliId: String(cliId || "") }),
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
        return filePath ? { canceled: false, filePaths: [filePath], filePath } : { canceled: true, filePaths: [] };
      },
      saveFileDialog: async (options = {}) => {
        const filePath = await tauriInvoke("pick_save_file", {
          options: { default_name: options?.defaultPath || "design.voo" },
        });
        return filePath ? { canceled: false, filePath } : { canceled: true };
      },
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

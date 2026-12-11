import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./index.css";
import "./canvas/ui_tokens.css";
import "./theme-light.css";
import "./canvas/color_picker/native-color-swatches.css";
import { applyEditorTheme, currentEditorTheme } from "./canvas/use_editor_theme.js";
import {
  loadCriticalLocale,
  loadLocale,
  resolveInitialLocale,
} from "./shared/i18n.js";
import { AppErrorBoundary } from "./shared/app_error_boundary.jsx";
import { installGlobalErrorHandlers } from "./shared/error_collector.js";
import { installTauriDesktopBridge } from "./shared/tauri_desktop_bridge.js";
import { installLocalDesktopBridge } from "./shared/local_desktop_bridge.js";
import { registerOfflineShell } from "./shared/offline_shell.js";
import { showOfflineShellUpdatePrompt } from "./shared/offline_shell_prompt.js";

function storedLocale() {
  try {
    return localStorage.getItem("ciw.locale");
  } catch {
    return null;
  }
}

async function bootstrap() {
  installTauriDesktopBridge();
  installLocalDesktopBridge();
  // Apply the stored chrome theme before the first paint (no light/dark flash).
  applyEditorTheme(currentEditorTheme());
  installGlobalErrorHandlers();

  let locale = "en";
  try {
    locale = resolveInitialLocale({
      stored: storedLocale(),
      languages: navigator.languages,
      automated: navigator.webdriver,
    });
    await loadCriticalLocale(locale).catch(() => {});
  } catch (err) {
    console.warn("[bootstrap] Locale initialization fallback:", err);
  }
  void loadLocale(locale).catch((error) => {
    console.warn(`[bootstrap] Full locale dictionary failed to load for "${locale}".`, error);
  });

  const rootElement = document.getElementById("root");
  if (rootElement) {
    try {
      ReactDOM.createRoot(rootElement).render(
        <React.StrictMode>
          <AppErrorBoundary>
            <App />
          </AppErrorBoundary>
        </React.StrictMode>
      );
    } catch (err) {
      console.error("[bootstrap] Root render exception:", err);
    }
  }

  // Flag-gated (VITE_OFFLINE_SHELL=1): no worker is registered in normal builds.
  registerOfflineShell({ onUpdateAvailable: () => showOfflineShellUpdatePrompt() });
}

bootstrap();

// Keep the MCP link outside the agent UI; a plain browser only links after opt-in.
if (typeof window !== "undefined" && typeof WebSocket !== "undefined" && !import.meta.env?.VITEST) {
  void import("./canvas/mcp/mcp_link_boot.js").then(({ bootCanvasMcpLink }) => bootCanvasMcpLink());
}

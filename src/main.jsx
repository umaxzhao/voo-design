import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./index.css";
import "./theme-light.css";
import "./canvas/color_picker/native-color-swatches.css";
import { applyEditorTheme, currentEditorTheme } from "./canvas/use_editor_theme.js";
import {
  loadCriticalLocale,
  loadLocale,
  resolveInitialLocale,
  t,
} from "./shared/i18n.js";
import { AppErrorBoundary } from "./shared/app_error_boundary.jsx";
import { installGlobalErrorHandlers } from "./shared/error_collector.js";
import { installTauriDesktopBridge } from "./shared/tauri_desktop_bridge.js";
import { installLocalDesktopBridge } from "./shared/local_desktop_bridge.js";
import { needsDesktopBrowser } from "./shared/online_editor_access.js";

const desktopBrowserRequired = needsDesktopBrowser(globalThis.window);

function storedLocale() {
  try {
    return localStorage.getItem("ciw.locale");
  } catch {
    return null;
  }
}

async function bootstrap() {
  if (!desktopBrowserRequired) {
    installTauriDesktopBridge();
    installLocalDesktopBridge();
    // Apply the stored chrome theme before the first paint.
    applyEditorTheme(currentEditorTheme());
    installGlobalErrorHandlers();
  }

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
  if (desktopBrowserRequired) {
    const root = document.getElementById("root");
    if (root) {
      document.documentElement.lang = locale === "zh" ? "zh-CN" : locale;
      ReactDOM.createRoot(root).render(
        <main
          data-testid="desktop-browser-notice"
          aria-labelledby="desktop-browser-notice-title"
          className="grid min-h-[100dvh] place-items-center bg-black px-6 py-10 text-neutral-100"
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-neutral-900 p-6">
            <h1 id="desktop-browser-notice-title" className="text-[15px] font-medium">
              {t("editor.desktopBrowser.title")}
            </h1>
            <p className="mt-3 text-xs leading-relaxed text-neutral-300">
              {t("editor.desktopBrowser.message")}
            </p>
            <a className="mt-5 inline-block text-xs text-accent-mint underline" href="/">
              {t("editor.desktopBrowser.home")}
            </a>
          </div>
        </main>
      );
    }
    return;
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
}

bootstrap();

// Keep the MCP link outside the agent UI; a plain browser only links after opt-in.
if (typeof window !== "undefined" && !desktopBrowserRequired &&
    typeof WebSocket !== "undefined" && !import.meta.env?.VITEST) {
  void import("./canvas/mcp/mcp_link_boot.js").then(({ bootCanvasMcpLink }) => bootCanvasMcpLink());
}

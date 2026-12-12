import VooBrandLogo from "./canvas/components/voo_brand_logo.jsx";
import { PopoverScopeContext, isOwnedPopoverTarget } from "./canvas/components/popover_scope.js";
import React, { useEffect, useId, useRef, useState } from "react";
import "./canvas/components/editor_mobile_layout.css";
import "./welcome_settings.css";
import CanvasTabBar from "./canvas/components/canvas_tab_bar.jsx";
import { Bolt, Bot, Download, FolderOpen, Save, Globe, MoreHorizontal, SlidersHorizontal } from "lucide-react";
import { useDesignStore } from "./store/design_store.js";
import { useI18n } from "./canvas/use_i18n.js";
import CollabAvatars from "./canvas/components/collab_avatars.jsx";
import { CommentLauncherHost } from "./canvas/components/comment_launcher_host.jsx";
import LazyModule from "./canvas/components/lazy_module.jsx";
// The settings drawer (and every tab in it) loads the first time it opens.
const loadSettingsDrawer = () => import("./canvas/components/settings_drawer.jsx");
import {
  requestWelcomeNew,
  WELCOME_MENU_ACTION_EVENT,
} from "./canvas/components/welcome_dashboard/welcome_events.js";
import { moveEditorMenuFocus } from "./canvas/components/editor_menu_navigation.js";
import { useWindowControls } from "./canvas/use_window_controls.js";
import DesktopWindowControls from "./canvas/components/desktop_window_controls.jsx";

/** Brand name shown in the title bar. A product name, not translatable copy. */
export const APP_DISPLAY_NAME = "VOO Create";

/** Space kept clear of the native macOS traffic lights (close/minimise/zoom). */
const MAC_TRAFFIC_LIGHT_INSET_PX = 74;

export { VooBrandLogo };

export default function AppTitleBar() {
  const isTauri = typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
  const isTauriMac =
    isTauri && /Mac/i.test(navigator?.platform || navigator?.userAgent || "");
  const isMac = window.electronAPI?.platform === "darwin" || isTauriMac;

  const isInteractiveTitleTarget = (target) =>
    Boolean(
      target?.closest?.(
        "button, input, textarea, select, a, [role='button'], [role='tab'], [role='menuitem']",
      ),
    );

  const handleTitleBarMouseDown = (event) => {
    if (!isTauri || event.button !== 0) return;
    if (isInteractiveTitleTarget(event.target)) return;
    event.preventDefault();
    void window.__TAURI_INTERNALS__?.invoke("plugin:window|start_dragging");
  };

  const handleTitleBarDoubleClick = (event) => {
    if (!isTauri) return;
    if (isInteractiveTitleTarget(event.target)) return;
    void window.__TAURI_INTERNALS__?.invoke("plugin:window|toggle_maximize");
  };
  const windowControls = useWindowControls();
  const welcomeOpen = useDesignStore((state) => state.welcomeOpen);
  const welcomeActionsReady = useDesignStore((state) => state.welcomeActionsReady);
  const welcomeActionsPending = welcomeOpen && !welcomeActionsReady;
  const setWelcomeOpen = useDesignStore((state) => state.setWelcomeOpen);
  const browserDrawerOpen = useDesignStore((state) => state.browserDrawerOpen);
  const setBrowserDrawerOpen = useDesignStore((state) => state.setBrowserDrawerOpen);
  const mobileToolsOpen = useDesignStore((state) => state.mobileToolsOpen);
  const setMobileToolsOpen = useDesignStore((state) => state.setMobileToolsOpen);
  const { t } = useI18n();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState("general");
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef(null);
  const moreScope = useId();
  // Home is lazy and has no editor event listeners until a document is opened.
  const handleOpenFile = () =>
    window.dispatchEvent(
      new CustomEvent(
        welcomeOpen ? WELCOME_MENU_ACTION_EVENT : "voo:file-open",
        { detail: welcomeOpen ? { action: "open-file" } : undefined },
      ),
    );

  const handleNewOrSave = () => {
    if (welcomeOpen) requestWelcomeNew();
    else window.dispatchEvent(new CustomEvent("voo:editor-export", { detail: { format: "voo" } }));
  };

  useEffect(() => {
    if (!moreOpen) return undefined;
    moreRef.current?.querySelector('[role="menuitem"]')?.focus();
    const handlePointerDown = (event) => {
      if (!moreRef.current?.contains(event.target) && !isOwnedPopoverTarget(event.target, moreScope)) setMoreOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setMoreOpen(false);
      moreRef.current?.querySelector('[aria-haspopup="menu"]')?.focus();
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [moreOpen, moreScope]);

  useEffect(() => {
    const handleOpenSettings = (e) => {
      if (e.detail?.tab) setSettingsTab(e.detail.tab);
      setSettingsOpen(true);
    };

    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ",") {
        e.preventDefault();
        setSettingsOpen((prev) => !prev);
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === "b" || e.key === "B")) {
        e.preventDefault();
        setBrowserDrawerOpen(!useDesignStore.getState().browserDrawerOpen);
      }
    };

    window.addEventListener("voo:open-settings", handleOpenSettings);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("voo:open-settings", handleOpenSettings);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return (
    <>
      <header
        data-testid="editor-top-bar"
        data-tauri-drag-region={isTauri ? "" : undefined}
        onMouseDown={handleTitleBarMouseDown}
        onDoubleClick={handleTitleBarDoubleClick}
        className="app-title-bar relative z-[60] flex h-[40px] shrink-0 items-center justify-between px-4 text-xs font-medium tracking-wide select-none"
        style={{
          ...(isMac ? { paddingLeft: MAC_TRAFFIC_LIGHT_INSET_PX } : {}),
          ...(windowControls.supported ? { paddingRight: 0, columnGap: 16 } : {}),
          WebkitAppRegion: "drag",
          background:
            "linear-gradient(-90deg, rgb(0, 0, 0) 70.123%, rgb(178, 255, 214) 89.855%)",
        }}
      >
        <div
          className="app-title-brand-row flex h-full min-w-0 items-center gap-2 leading-none"
          style={{ WebkitAppRegion: "no-drag" }}
        >
          <button
            type="button"
            onClick={() => setWelcomeOpen(!welcomeOpen)}
            className="flex h-7 items-center gap-1.5 font-medium text-black tracking-normal hover:opacity-80 transition-opacity cursor-pointer rounded-lg px-1.5"
            title={
              welcomeOpen ? t("titlebar.backToCanvas") : t("titlebar.home")
            }
          >
            <VooBrandLogo className="size-5 text-black" />
            <span className="font-mono text-[12px] font-medium text-black tracking-tight">
              {APP_DISPLAY_NAME}
            </span>
          </button>

          {/* Project tabs are an editor affordance; the welcome screen owns its own navigation. */}
          {!welcomeOpen && (
            <div className="app-title-tabs flex min-w-0 flex-1 items-center pl-0.5">
              <CanvasTabBar />
            </div>
          )}
        </div>

        <div
          data-testid="editor-top-bar-actions"
          className="app-title-actions flex h-full shrink-0 flex-nowrap items-center gap-2 text-neutral-300 text-[11px]"
          style={{ WebkitAppRegion: "no-drag" }}
        >
          {/* Presence and share live beside the file actions, only while a document is open. */}
          {welcomeOpen ? null : (
            <>
              <div className="app-title-desktop-collab contents">
                <CollabAvatars />
                <div
                  className="h-4 w-px shrink-0 bg-white/10"
                  aria-hidden="true"
                />
              </div>
              {!browserDrawerOpen ? <CommentLauncherHost /> : null}
            </>
          )}
          <button
            className="app-title-desktop-action disabled:cursor-wait disabled:opacity-40 inline-flex h-7 shrink-0 items-center justify-center whitespace-nowrap leading-none cursor-pointer rounded-lg px-2.5 py-1 text-neutral-400 transition-colors hover:bg-white/10 hover:text-neutral-200 font-medium"
            type="button"
            data-testid="titlebar-import"
            disabled={welcomeActionsPending}
            onClick={handleOpenFile}
            title={t("titlebar.openTitle")}
            aria-label={t("titlebar.openTitle")}
          >
            <span className="app-title-action-label">{t("titlebar.open")}</span>
          </button>
          {/* Autosave stays active while Save lets the user choose a file format. */}
          <button
            className="app-title-desktop-action disabled:cursor-wait disabled:opacity-40 inline-flex h-7 shrink-0 items-center justify-center whitespace-nowrap leading-none cursor-pointer rounded-lg bg-white px-3 py-1 font-medium text-black transition-opacity hover:opacity-90"
            type="button"
            data-testid="titlebar-export"
            onClick={handleNewOrSave}
            title={
              welcomeOpen
                ? t("welcome.actions.newFile")
                : t("common.save")
            }
            aria-label={
              welcomeOpen
                ? t("welcome.actions.newFile")
                : t("common.save")
            }
          >
            <span className="app-title-action-label">
              {welcomeOpen ? t("welcome.header.new") : t("common.save")}
            </span>
          </button>
          {/* Embedded Web Browser Action (desktop only; hidden on mobile) */}
          <button
            type="button"
            data-testid="titlebar-browser-button"
            aria-pressed={browserDrawerOpen}
            aria-label={t("titlebar.browser")}
            title={t("titlebar.browser")}
            onClick={() => setBrowserDrawerOpen(!browserDrawerOpen)}
            className={`app-title-desktop-action flex size-7 cursor-pointer items-center justify-center rounded-lg transition-colors ${
              browserDrawerOpen
                ? "bg-[#a7ffd4] text-black"
                : "text-white/60 hover:bg-white/10 hover:text-white"
            }`}
            style={{ WebkitAppRegion: "no-drag" }}
          >
            <Globe size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <div ref={moreRef} className="app-title-mobile-more relative hidden">
            <button
              type="button"
              aria-label={t("titlebar.more")}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              aria-controls={moreOpen ? "titlebar-more-menu" : undefined}
              title={t("titlebar.more")}
              onClick={() => setMoreOpen((open) => !open)}
              className="flex size-10 items-center justify-center rounded-lg text-neutral-300 hover:bg-white/10"
            >
              <MoreHorizontal size={19} aria-hidden="true" />
            </button>
            {moreOpen ? (
              <PopoverScopeContext.Provider value={moreScope}>
              <div
                id="titlebar-more-menu"
                role="menu"
                onKeyDown={(event) =>
                  moveEditorMenuFocus(event, event.currentTarget)
                }
                aria-label={t("titlebar.more")}
                className="absolute right-0 top-full z-[100] mt-1.5 flex min-w-48 flex-col gap-1 rounded-xl bg-neutral-900 p-1.5 text-left text-[12px] shadow-panel"
              >
                <button
                  type="button"
                  data-testid="titlebar-export-mobile"
                  role="menuitem"
                  disabled={welcomeActionsPending}
                  onClick={() => {
                    setMoreOpen(false);
                    handleOpenFile();
                  }}
                  className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-neutral-200 hover:bg-white/10"
                >
                  <FolderOpen size={16} aria-hidden="true" />
                  <span>{t("titlebar.open")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="titlebar-export-menu-item"
                  onClick={() => {
                    setMoreOpen(false);
                    // The menu item unmounts: focus the persistent trigger so
                    // the Export dialog has somewhere to return focus to.
                    moreRef.current?.querySelector("button")?.focus();
                    handleNewOrSave();
                  }}
                  className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-neutral-200 hover:bg-white/10"
                >
                  {welcomeOpen ? <Download size={16} aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
                  <span>
                    {welcomeOpen ? t("welcome.header.new") : t("common.save")}
                  </span>
                </button>
                {welcomeOpen ? null : (
                  <div role="none" className="pt-1">
                    <CollabAvatars />
                  </div>
                )}
              </div>
              </PopoverScopeContext.Provider>
            ) : null}
          </div>
          {!welcomeOpen && (
            <button
              type="button"
              aria-label={t("welcome.settings.open")}
              title={t(
                welcomeOpen ? "titlebar.settingsTitle" : "titlebar.prefsTitle",
              )}
              onClick={() => setSettingsOpen(true)}
              // 28px hit area; -m-1 keeps the layout footprint at 20px.
              className="-m-1 flex size-7 cursor-pointer items-center justify-center text-white/55 transition-opacity hover:text-white"
              style={{ WebkitAppRegion: "no-drag" }}
            >
              <Bolt size={14} aria-hidden="true" />
            </button>
          )}
          <DesktopWindowControls controls={windowControls} />
        </div>
      </header>

      {welcomeOpen && (
        <button
          type="button"
          aria-label={t("welcome.settings.open")}
          title={t("titlebar.settingsTitle")}
          onClick={() => setSettingsOpen(true)}
          className="welcome-settings-button fixed bottom-3 left-2.5 z-[60] flex min-h-12 min-w-12 cursor-pointer items-center gap-2.5 rounded-xl bg-black px-2.5 text-xs font-medium text-neutral-400 transition-colors hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-mint"
        >
          <Bolt size={14} aria-hidden="true" />
          <span>{t("welcome.settings.open")}</span>
        </button>
      )}

      {/* Settings Modal Drawer */}
      <LazyModule
        loader={loadSettingsDrawer}
        componentProps={{
          open: settingsOpen,
          onClose: () => setSettingsOpen(false),
          initialTab: settingsTab,
        }}
      />
    </>
  );
}

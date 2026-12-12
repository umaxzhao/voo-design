import { confirmAction } from "./canvas/components/confirm_action_service.js";
import ConfirmActionHost from "./canvas/components/confirm_action_host.jsx";
import { MOBILE_LAYOUT_QUERY } from "./shared/viewport_breakpoints.js";
import React, { useEffect, useRef, useState, Suspense, lazy } from "react";
import { Pencil } from "lucide-react";
import ReleaseUI from "./release_ui.jsx";
const ImageEditor = lazy(() => import("./canvas/components/image_editor.jsx"));
import AppTitleBar from "./app_title_bar.jsx";
import DesignBotDock from "./canvas/components/agent-panel/design_bot_dock.jsx";
import DesignBotAvatar from "./canvas/components/agent-panel/design_bot_avatar.jsx";
import MobileEditSheet from "./canvas/components/mobile_edit_sheet.jsx";
import { useActiveDesignBot } from "./canvas/components/agent-panel/use_active_design_bot.js";
const WelcomeDashboard = lazy(() => import("./canvas/components/welcome_dashboard.jsx"));
import PageSwitcher from "./canvas/components/page_switcher.jsx";
import ImageSizeNotice from "./canvas/components/image_size_notice.jsx";
import CrashRecoveryPrompt from "./canvas/components/crash_recovery_prompt.jsx";
import LoadingModal from "./canvas/components/loading_modal.jsx";
const CanvasAgentPanel = lazy(() => import("./canvas/components/canvas_agent_panel.jsx"));
const BrowserDrawer = lazy(() => import("./canvas/components/browser_drawer/browser_drawer.jsx"));
import OnboardingLazyPage from "./canvas/components/onboarding/onboarding_lazy_page.jsx";
import {
  markOnboardingSeen,
  shouldShowOnboarding,
} from "./canvas/components/onboarding/onboarding_state.js";
import { shouldShowFirstRun } from "./canvas/components/first_run_state.js";
import {
  isEmbedPage,
  isHarnessPage,
  isMcpCompanionPage,
  shouldHideInAppAiPage,
} from "./shared/embed_mode.js";
import { useI18n } from "./canvas/use_i18n.js";
import { documentLabel, pageTitle } from "./canvas/components/canvas_tab_label.js";
import { isAgentEnabled, useAgentEnabled } from "./canvas/use_editor_setting.js";
import { useDesignStore } from "./store/design_store.js";
import { closeActiveDocumentTab } from "./canvas/store/document_tab_close.js";
import { rememberDraft, reloadEntry, restoreReloadEntry, unusedDraftLabel } from "./canvas/store/draft-reload.js";
import { isEditorAutoSaveEnabled } from "./canvas/use_editor_setting.js";
import {
  VOO_FILE_FORMAT,
  VOO_FILE_VERSION,
} from "../electron/voo_format.js";
import { exportFormatForMenuAction } from "./shared/editor_menu_actions.js";
import {
  bootstrapRemoteServerFromLocation,
  getActiveRemoteServer,
} from "./shared/remote_server_client.js";

const isEmbed = isEmbedPage();
// The harness panel keeps the product chrome (title bar + mint frame) and only
// wants the side effects of an embedded session.
const isHarnessPanel = isHarnessPage();
const isMcpCompanion = isMcpCompanionPage();
const hideInAppAi = shouldHideInAppAiPage();

export default function App() {
  const activeDocumentId = useDesignStore(s => s.activeDocumentId);
  const openDocuments = useDesignStore(s => s.openDocuments);
  const fileName = useDesignStore(s => s.fileName);
  const activeLabel = openDocuments?.find((document) => document.id === activeDocumentId)
    ? documentLabel(openDocuments.find((document) => document.id === activeDocumentId), true, fileName)
    : "";
  useEffect(() => {
    document.title = pageTitle(activeLabel);
  }, [activeLabel]);
  const welcomeOpen = useDesignStore((s) => s.welcomeOpen);
  const documentLoading = useDesignStore((s) => s.documentLoading);
  // The AI panel state is managed in design_store for hybrid agent coordination
  const agentOpen = useDesignStore((s) => s.agentPanelOpen);
  const agentGenerating = useDesignStore((s) => s.agentGenerating);
  const pendingAgentIntent = useDesignStore((s) => s.pendingAgentIntent);
  const [activeBot] = useActiveDesignBot();
  const setAgentOpen = useDesignStore((s) => s.setAgentPanelOpen);
  const browserDrawerOpen = useDesignStore((s) => s.browserDrawerOpen);
  const setBrowserDrawerOpen = useDesignStore((s) => s.setBrowserDrawerOpen);
  const mobileToolsOpen = useDesignStore((s) => s.mobileToolsOpen);
  const setMobileToolsOpen = useDesignStore((s) => s.setMobileToolsOpen);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(MOBILE_LAYOUT_QUERY).matches
      : false,
  );
  const [mobileCanvasPct, setMobileCanvasPct] = useState(64);
  const workspaceRef = useRef(null);
  const splitDragRef = useRef(null);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const mq = window.matchMedia(MOBILE_LAYOUT_QUERY);
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);
  const agentEnabled = useAgentEnabled();
  const hideAgentUi = hideInAppAi || !agentEnabled;
  const mobileSplit = isMobileViewport && !welcomeOpen && !browserDrawerOpen && !hideAgentUi;
  const mobileBotSplit = mobileSplit && !mobileToolsOpen;
  const mobileEditSplit = mobileSplit && mobileToolsOpen;
  const effectiveAgentOpen = hideAgentUi
    ? false
    : mobileBotSplit
      ? true
      : mobileEditSplit
        ? false
        : agentOpen;
  const handleSplitPointerDown = (event) => {
    const rect = workspaceRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    splitDragRef.current = { startY: event.clientY, moved: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const handleSplitPointerMove = (event) => {
    if (!splitDragRef.current) return;
    if (Math.abs(event.clientY - splitDragRef.current.startY) > 6) {
      splitDragRef.current.moved = true;
    }
    const rect = workspaceRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    const pct = Math.round(((event.clientY - rect.top) / rect.height) * 100);
    setMobileCanvasPct(Math.max(25, Math.min(75, pct)));
  };
  const handleSplitPointerUp = (event) => {
    const drag = splitDragRef.current;
    splitDragRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (drag && !drag.moved) {
      // Tap cycles compact-bot (64%) -> expanded-bot (42%) -> canvas-focus (76%).
      setMobileCanvasPct((prev) => (prev >= 56 && prev < 70 ? 42 : prev < 56 ? 76 : 64));
    }
  };
  const [firstRunReopened, setFirstRunReopened] = useState(false);
  const [firstRunOpen, setFirstRunOpen] = useState(
    () =>
      !isEmbed &&
      !isMcpCompanion &&
      new URLSearchParams(globalThis.location?.search ?? "").get("firstRun") === "1" &&
      shouldShowFirstRun(),
  );
  const [onboardingOpen, setOnboardingOpen] = useState(
    () => !firstRunOpen && !isEmbed && !isHarnessPanel && !isMcpCompanion && shouldShowOnboarding(),
  );
  useEffect(() => {
    if (onboardingOpen) void markOnboardingSeen().catch(() => {});
  }, [onboardingOpen]);
  const { t } = useI18n();
  useEffect(() => {
    const desktop = window.vooDesktop;
    if (!desktop?.takePendingVooFiles) return undefined;
    let active = true;
    let draining = false;
    let requested = false;
    const openPending = async () => {
      requested = true;
      if (draining) return;
      draining = true;
      try {
        while (active && requested) {
          requested = false;
          const paths = await desktop.takePendingVooFiles();
          if (!paths.length) continue;
          const { openVooProject } = await import("./canvas/store/open-project.js");
          for (const fileOrPath of paths) {
            try {
              const result = await openVooProject({ store: useDesignStore.getState(), fileOrPath });
              if (!result?.success) throw new Error("voo-document-open-failed");
              setOnboardingOpen(false);
            } catch (error) {
              console.error("Failed to open VOO document from Finder", error);
              // Keep the localized summary, but surface why the file was refused.
              const reason = error?.message && error.message !== "voo-document-open-failed"
                ? `\n${error.message}` : "";
              window.alert(`${t("editor.openFailed")}${reason}`);
            }
          }
        }
      } catch (error) {
        console.error("Failed to receive VOO documents from Finder", error);
      } finally {
        draining = false;
      }
    };
    // Defer the first drain so Strict Mode's initial cleanup cannot consume the queue.
    queueMicrotask(openPending);
    window.addEventListener("voo:tauri-open-files", openPending);
    return () => {
      active = false;
      window.removeEventListener("voo:tauri-open-files", openPending);
    };
  }, [t]);
  // Defer the heavy editor on the first welcome screen. Once opened, keep it
  // mounted behind the welcome overlay so history and pending edits survive.
  const [editorActivated, setEditorActivated] = useState(false);
  const needsEditor = Boolean(activeDocumentId) || !welcomeOpen;
  useEffect(() => {
    if (needsEditor) setEditorActivated(true);
  }, [needsEditor]);

  // When embedded in an IDE webview/iframe or the harness side panel, auto-open
  // an untitled project if none exists.
  useEffect(() => {
    const session = new URLSearchParams(location.search).get("chatSession");
    if (isEmbed && /^(chatgpt|gemini)-[a-zA-Z0-9_-]{1,180}$/.test(session ?? "") &&
        location.ancestorOrigins?.[0]?.startsWith("chrome-extension://")) {
      const controller = new AbortController();
      void import("./canvas/chat_session_canvas.js").then(({ connectChatCanvas }) =>
        connectChatCanvas(session, useDesignStore, controller.signal)).catch(console.error);
      return () => controller.abort();
    }
    if (isEmbed || isHarnessPanel) {
      const store = useDesignStore.getState();
      if (store.welcomeOpen && !store.activeDocumentId) {
        store.newVooProject({ label: "Untitled" });
      }
      return;
    }
    if (new URLSearchParams(location.search).has("r") || location.pathname.startsWith("/r/")) return;
    let active = true;
    const current = () => {
      const state = useDesignStore.getState();
      return active && state.welcomeOpen && !state.activeDocumentId ? state : null;
    };
    const entry = reloadEntry();
    const unsubscribe = useDesignStore.subscribe((state, previous) => {
      if (state.activeDocumentId !== previous.activeDocumentId || state.fileName !== previous.fileName ||
          state.filePath !== previous.filePath || state.fileHandle !== previous.fileHandle ||
          state.welcomeOpen !== previous.welcomeOpen) rememberDraft(state);
    });
    const start = () => {
      if (isMcpCompanion) current()?.newVooProject({ label: unusedDraftLabel() });
    };
    if (entry && current()) {
      void restoreReloadEntry(entry, current).then(ok => { if (!ok) start(); }).catch(error => {
        console.warn("[VOO] Could not restore local draft", error);
        start();
      });
    } else start();
    return () => { active = false; unsubscribe(); };
  }, []);

  // When opened with a collaboration room in URL (e.g. ?r=xxxx or /r/xxxx),
  // open the workspace canvas and auto-join the peer-to-peer session
  useEffect(() => {
    const checkAndJoinRoom = async () => {
      const { roomIdFromLocation } = await import("./canvas/collab/room.js");
      const roomId = roomIdFromLocation();
      if (!roomId) return;

      const store = useDesignStore.getState();
      if (!store.activeDocumentId) {
        store.newVooProject({ label: "Shared Design" });
      }

      const { autoJoinFromLocation } = await import("./canvas/collab/use_collab.js");
      await autoJoinFromLocation();
    };
    void checkAndJoinRoom();
    void (async () => {
      const paired = await bootstrapRemoteServerFromLocation();
      const target = paired?.ok ? paired.server : null;
      const active = target || getActiveRemoteServer();
      if (!active) return;
      // Auto-join host's live collab canvas when opened via a shared remote link
      // (or when the browser is served directly from the host's origin).
      const sameOrigin =
        typeof window !== "undefined" &&
        window.location?.origin &&
        active.url === window.location.origin;
      if (target || sameOrigin) {
        const { joinRemoteServerCollab } = await import("./canvas/collab/use_remote_collab.js");
        await joinRemoteServerCollab({ serverUrl: active.url, token: active.token });
      }
    })();
  }, []);

  // Listen for Electron native menu actions and Agent panel trigger events
  useEffect(() => {
    const handleOpenAgent = () => {
      if (isAgentEnabled()) setAgentOpen(true);
    };
    const handleToggleAgent = () => {
      if (isAgentEnabled()) setAgentOpen(!useDesignStore.getState().agentPanelOpen);
    };
    const handleOpenFirstRun = () => {
      if (firstRunOpen) return;
      setFirstRunReopened(true); setFirstRunOpen(true);
    };
    window.addEventListener("voo:open-first-run", handleOpenFirstRun);
    const handleOpenOnboarding = () => setOnboardingOpen(true);
    const handleOpenBrowser = () => setBrowserDrawerOpen(true);
    window.addEventListener("voo:open-agent-panel", handleOpenAgent);
    window.addEventListener("voo:toggle-agent-panel", handleToggleAgent);
    window.addEventListener("voo:agent-prompt", handleOpenAgent);
    window.addEventListener("voo:open-browser", handleOpenBrowser);
    window.addEventListener("voo:open-onboarding", handleOpenOnboarding);

    let unsubscribeMenu = null;
    if (window.electronAPI?.onMenuAction) {
      unsubscribeMenu = window.electronAPI.onMenuAction((action) => {
        switch (action) {
          case "help:first-run":
            handleOpenFirstRun();
            break;
          case "help:onboarding":
            window.dispatchEvent(new CustomEvent("voo:open-onboarding"));
            break;
          case "file:new":
            window.dispatchEvent(new CustomEvent("voo:file-new"));
            break;
          case "file:open":
            window.dispatchEvent(new CustomEvent("voo:file-open"));
            break;
          case "file:save":
            window.dispatchEvent(new CustomEvent("voo:file-save"));
            break;
          case "file:saveAs":
            window.dispatchEvent(new CustomEvent("voo:file-save-as"));
            break;
          case "file:closeTab":
            closeActiveDocumentTab(
              useDesignStore,
              () => {
                if (isEditorAutoSaveEnabled()) return true;
                void confirmAction({
                  title: t("editor.exit.confirmTitle"),
                  body: t("editor.exit.confirmBody"),
                  testId: "confirm-close-tab",
                }).then((confirmed) => {
                  if (confirmed) closeActiveDocumentTab(useDesignStore, () => true);
                });
                return false;
              },
            );
            break;
          case "edit:undo":
            window.__vooEditor?.undo?.();
            break;
          case "edit:redo":
            window.__vooEditor?.redo?.();
            break;
          case "view:fit":
            window.__vooEditor?.getViewport?.()?.zoomToFit?.();
            break;
          case "view:actualSize":
            window.__vooEditor?.getViewport?.()?.zoomToHundred?.();
            break;
          default: {
            // File > Export PNG/SVG/PSD opens the same export dialog as the
            // title-bar action, preselecting the requested format.
            const format = exportFormatForMenuAction(action);
            if (format) {
              window.dispatchEvent(
                new CustomEvent("voo:editor-export", { detail: { format } }),
              );
            }
            break;
          }
        }
      });
    }

    return () => {
      window.removeEventListener("voo:open-first-run", handleOpenFirstRun);
      window.removeEventListener("voo:open-agent-panel", handleOpenAgent);
      window.removeEventListener("voo:toggle-agent-panel", handleToggleAgent);
      window.removeEventListener("voo:agent-prompt", handleOpenAgent);
      window.removeEventListener("voo:open-onboarding", handleOpenOnboarding);
      window.removeEventListener("voo:open-browser", handleOpenBrowser);
      if (unsubscribeMenu) unsubscribeMenu();
    };
  }, [firstRunOpen]);

  return (
    <>
    <a
      href="#main-workspace"
      className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[200] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:text-xs focus:font-medium focus:text-black"
    >
      {t("app.skipToContent")}
    </a>
    <main
      id="main-workspace"
      tabIndex={-1}
      data-embed={isEmbed ? "true" : undefined}
      className="app-root-frame relative flex h-full w-full select-none flex-col"
      style={{ background: "#000" }}
    >
      <h1 className="sr-only">{activeLabel || "VOO Create"}</h1>
      {!isEmbed && <CrashRecoveryPrompt />}
      {!isEmbed && <ImageSizeNotice />}
      {!isEmbed && <AppTitleBar />}
      {!isEmbed && <ReleaseUI />}
      <div
        ref={workspaceRef}
        className="relative flex min-h-0 flex-1"
        data-testid="editor-workspace-layout"
        data-agent-open={effectiveAgentOpen && !welcomeOpen && !browserDrawerOpen ? "true" : "false"}
        data-browser-open={browserDrawerOpen ? "true" : "false"}
        data-mobile-bot-split={mobileBotSplit ? "true" : "false"}
        data-mobile-tools-open={mobileEditSplit ? "true" : "false"}
        style={mobileSplit ? { "--mobile-canvas-pct": `${mobileCanvasPct}%` } : undefined}
      >
        {/* The borderless rounded shell wraps the workspace below the title bar. */}
        <div className="editor-shell relative min-h-0 min-w-0 flex-1" data-testid="editor-shell">
          <div className="editor-shell-inner flex flex-col">
            <div className="relative min-h-0 flex-1 overflow-hidden">
              {editorActivated || needsEditor ? (
                <Suspense fallback={
                  <div role="status" className="absolute inset-0 flex items-center justify-center">
                    <LoadingModal label={t("editor.loading")} showLabel={false} />
                  </div>
                }>
                  <ImageEditor
                    key={activeDocumentId}
                    visible={!welcomeOpen}
                    agentVisible={effectiveAgentOpen && !welcomeOpen}
                  />
                </Suspense>
              ) : null}
              {welcomeOpen && (
                <div className="editor-welcome-overlay absolute inset-0 z-50 overflow-hidden rounded-3xl bg-[#0c0c0c]">
                  <Suspense fallback={null}>
                    <WelcomeDashboard />
                  </Suspense>
                </div>
              )}
              {!hideAgentUi && isMobileViewport && !welcomeOpen && !browserDrawerOpen && (
                <>
                  {mobileToolsOpen ? (
                    <DesignBotDock
                      activeBot={activeBot}
                      agentGenerating={agentGenerating}
                      onOpenPanel={() => setMobileToolsOpen(false)}
                      onBotClick={() => setMobileToolsOpen(false)}
                      commentsEnabled={isMobileViewport}
                    />
                  ) : null}
                  {/* Kept mounted while the drawer is open so Escape can restore focus to it. */}
                  <button
                    type="button"
                    data-testid="mobile-tools-toggle"
                    aria-pressed={mobileToolsOpen}
                    aria-expanded={mobileToolsOpen}
                    aria-label={t("titlebar.mobileTools")}
                    title={t("titlebar.mobileTools")}
                    onClick={() => setMobileToolsOpen(true)}
                    className={`absolute bottom-3 right-3 z-[60] flex h-10 w-10 items-center justify-center rounded-full bg-neutral-900/95 text-neutral-100 shadow-menu backdrop-blur-md outline-none transition-colors hover:bg-neutral-800 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${mobileToolsOpen ? "hidden" : ""}`}
                  >
                    <Pencil size={16} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
        {/* Zero-height anchor at the canvas edge: the perch sits above the
            split handle, so its DOM order matches its visual order. */}
        {mobileBotSplit && (
          <div className="relative h-0 shrink-0">
            <button
              type="button"
              data-testid="mobile-bot-perch"
              aria-label={t("agent.bot.switch")}
              title={activeBot?.bot?.codename || "Voo"}
              onClick={() => {
                const trigger = workspaceRef.current?.querySelector('[data-testid="design-bot-trigger"]');
                trigger?.click();
              }}
              className="mobile-bot-perch hidden"
            >
              <DesignBotAvatar bot={activeBot} size={52} animated />
            </button>
          </div>
        )}
        {mobileSplit && (
          <button
            type="button"
            data-testid="mobile-split-handle"
            aria-label={t("titlebar.mobileSplitResize")}
            onPointerDown={handleSplitPointerDown}
            onPointerMove={handleSplitPointerMove}
            onPointerUp={handleSplitPointerUp}
            onPointerCancel={handleSplitPointerUp}
            className="mobile-split-handle hidden"
          >
            <span aria-hidden="true" className="h-1 w-9 rounded-full bg-white/25" />
          </button>
        )}
        <Suspense fallback={browserDrawerOpen ? <aside className="voo-browser-drawer" aria-hidden="true" /> : null}>
          <BrowserDrawer open={browserDrawerOpen} onClose={() => setBrowserDrawerOpen(false)} />
        </Suspense>
        {/* The assistant sits outside the green frame, beside it (or below it on mobile Bot-first split). */}
        {!hideAgentUi &&
          (effectiveAgentOpen || agentGenerating || Boolean(pendingAgentIntent)) &&
          !welcomeOpen &&
          !browserDrawerOpen && (
            <aside
              aria-hidden={!effectiveAgentOpen || undefined}
              className={
                effectiveAgentOpen
                  ? "relative flex w-[376px] shrink-0 flex-col py-3 pr-3"
                  : "hidden"
              }
            >
              <Suspense fallback={null}>
                <CanvasAgentPanel
                  onClose={() => {
                    if (isMobileViewport) {
                      setMobileToolsOpen(true);
                    } else {
                      setAgentOpen(false);
                    }
                  }}
                />
              </Suspense>
            </aside>
          )}
        {mobileEditSplit && (
          <aside className="relative flex w-full shrink-0 flex-col">
            <MobileEditSheet onClose={() => setMobileToolsOpen(false)} />
          </aside>
        )}
        {!welcomeOpen && !browserDrawerOpen && !mobileSplit && <PageSwitcher />}
        {!hideAgentUi && !isMobileViewport && !effectiveAgentOpen && !welcomeOpen && !browserDrawerOpen && (
          <DesignBotDock
            activeBot={activeBot}
            agentGenerating={agentGenerating}
            onOpenPanel={() => setAgentOpen(true)}
          />
        )}
      </div>
      {/* Covers everything while a document opens, so partial frames never show. */}
      {documentLoading ? (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-sm"
        >
          <LoadingModal label={documentLoading} showLabel={false} />
        </div>
      ) : null}
      <OnboardingLazyPage
        open={firstRunOpen}
        pageId="first-run"
        componentProps={{
          open: firstRunOpen,
          reopened: firstRunReopened,
          onClose: () => setFirstRunOpen(false),
          onStart: (template) => {
            const store = useDesignStore.getState();
            if (!template) store.newVooProject();
            else store.loadVooProject({
              vooData: { format: VOO_FILE_FORMAT, version: VOO_FILE_VERSION, kind: "design", document: template.createDoc(), assets: {} },
              fileName: `${template.title}.voo`,
            });
          },
        }}
      />
      <OnboardingLazyPage
        open={onboardingOpen}
        pageId="guide"
        componentProps={{
          open: onboardingOpen,
          onClose: () => setOnboardingOpen(false),
        }}
      />
      <ConfirmActionHost />
    </main>
    </>
  );
}

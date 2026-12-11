import React, { useEffect, useRef, useState } from "react";
import { confirmAction } from "./confirm_action_service.js";
import {
  ChevronDown,
  Clock3,
  File,
  FolderOpen,
  Image,
  Keyboard,
  LayoutGrid,
  List,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useI18n } from "../use_i18n.js";
import { useDesignStore } from "../../store/design_store.js";
import CanvasTabStrip from "./canvas_tab_strip.jsx";
import { documentLabel } from "./canvas_tab_label.js";
import { EDITOR_AUTOSAVE_SETTING, useEditorSetting } from "../use_editor_setting.js";
import {
  WELCOME_FOLDERS_EVENT,
  WELCOME_MENU_ACTION_EVENT,
} from "./welcome_dashboard/welcome_events.js";
import EditorTooltip from "./editor_tooltip.jsx";

/** Shows open projects as tabs on desktop and a single project menu on mobile. */
export default function CanvasTabBar() {
  const { t } = useI18n();
  const fileName = useDesignStore((state) => state.fileName);
  const isDirty = useDesignStore((state) => state.isDirty);
  const autoSave = useEditorSetting(EDITOR_AUTOSAVE_SETTING, true) !== false;
  const showUnsavedIndicator = !autoSave;
  const welcomeOpen = useDesignStore((state) => state.welcomeOpen);
  const documents = useDesignStore((state) => state.openDocuments);
  const activeId = useDesignStore((state) => state.activeDocumentId);
  const switchDocument = useDesignStore((state) => state.switchDocument);
  const closeDocument = useDesignStore((state) => state.closeDocument);
  const newVooProject = useDesignStore((state) => state.newVooProject);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [welcomeFolders, setWelcomeFolders] = useState([]);
  const mobileMenuRef = useRef(null);
  const activeDocument = documents.find(
    (document) => document.id === activeId,
  );
  const activeLabel = activeDocument
    ? documentLabel(activeDocument, true, fileName)
    : t("canvasTabs.selectProject");
  const dispatchWelcomeAction = (action, value = undefined) => {
    window.dispatchEvent(
      new CustomEvent(WELCOME_MENU_ACTION_EVENT, {
        detail: { action, value },
      }),
    );
    setMobileMenuOpen(false);
  };

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const closeOutside = (event) => {
      if (!mobileMenuRef.current?.contains(event.target)) {
        setMobileMenuOpen(false);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setMobileMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    const updateFolders = (event) => setWelcomeFolders(event.detail ?? []);
    window.addEventListener(WELCOME_FOLDERS_EVENT, updateFolders);
    return () => window.removeEventListener(WELCOME_FOLDERS_EVENT, updateFolders);
  }, []);

  return (
    <>
      <CanvasTabStrip
        documents={documents}
        activeId={activeId}
        fileName={fileName}
        isDirty={isDirty}
        showUnsavedIndicator={showUnsavedIndicator}
        welcomeOpen={welcomeOpen}
        onSwitch={switchDocument}
        onClose={(id) =>
          closeDocument(id, () => {
            if (autoSave) return true;
            void confirmAction({
              title: t("editor.exit.confirmTitle"),
              body: t("editor.exit.confirmBody"),
              testId: "confirm-close-tab",
            }).then((confirmed) => { if (confirmed) closeDocument(id, () => true); });
            return false;
          })
        }
        onNew={() => newVooProject()}
      />

      <div
        ref={mobileMenuRef}
        className="canvas-tab-bar-mobile relative min-w-0 flex-1"
        style={{ WebkitAppRegion: "no-drag" }}
      >
        <button
          type="button"
          data-testid="mobile-project-switcher"
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-project-switcher-options"
          aria-label={t("canvasTabs.label")}
          onClick={() => setMobileMenuOpen((open) => !open)}
          className={`flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors ${
            activeDocument && !welcomeOpen
              ? "bg-neutral-800/75 text-white"
              : "bg-neutral-800/50 text-white/85"
          }`}
          title={activeLabel}
        >
          <span className="min-w-0 truncate text-left">{activeLabel}</span>
          {activeDocument && !welcomeOpen && showUnsavedIndicator ? (
            isDirty ? (
              <span
                role="img"
                aria-label={t("canvasTabs.unsaved")}
                title={t("canvasTabs.unsaved")}
                className="size-1.5 shrink-0 rounded-full border border-amber-400"
              />
            ) : (
              <span
                role="img"
                aria-label={t("common.saved")}
                title={t("common.saved")}
                className="size-1.5 shrink-0 rounded-full bg-[#a7ffd4]/75"
              />
            )
          ) : null}
          <ChevronDown
            size={12}
            className="shrink-0 text-white/60"
            aria-hidden="true"
          />
        </button>
        {mobileMenuOpen ? (
          <div
            id="mobile-project-switcher-options"
            aria-label={t("canvasTabs.label")}
            className={
              "absolute top-full z-[90] mt-1.5 max-h-[min(74dvh,34rem)] min-w-48 max-w-[min(22rem,calc(100vw-1rem))] overflow-y-auto rounded-xl bg-neutral-950 p-1.5 text-[11px] shadow-menu left-1/2 w-[min(22rem,calc(100vw-1rem))] -translate-x-1/2" +
              (welcomeOpen ? " welcome-mobile-project-menu" : "")
            }
          >
            {welcomeOpen ? (
              <>
                <div className="welcome-mobile-menu-section flex flex-col gap-0.5">
                  <button type="button" role="menuitem" onClick={() => dispatchWelcomeAction("search")} className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-left text-neutral-300 hover:bg-white/10">
                    <Search size={14} aria-hidden="true" />
                    <span>{t("welcome.search.placeholder")}</span>
                  </button>
                  <button type="button" role="menuitem" onClick={() => dispatchWelcomeAction("tab", "recents")} className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-left text-neutral-300 hover:bg-white/10">
                    <Clock3 size={14} aria-hidden="true" />
                    <span>{t("welcome.nav.recents")}</span>
                  </button>
                  <button type="button" role="menuitem" onClick={() => dispatchWelcomeAction("tab", "drafts")} className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-left text-neutral-300 hover:bg-white/10">
                    <File size={14} aria-hidden="true" />
                    <span>{t("welcome.nav.drafts")}</span>
                  </button>
                  <button type="button" role="menuitem" onClick={() => dispatchWelcomeAction("tab", "starred")} className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-left text-neutral-300 hover:bg-white/10">
                    <Star size={14} aria-hidden="true" />
                    <span>{t("welcome.nav.starred")}</span>
                  </button>
                  <button type="button" role="menuitem" onClick={() => dispatchWelcomeAction("tab", "trash")} className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-left text-neutral-300 hover:bg-white/10">
                    <Trash2 size={14} aria-hidden="true" />
                    <span>{t("welcome.nav.trash")}</span>
                  </button>
                  {welcomeFolders.map((folder) => (
                    <button
                      key={folder.name}
                      type="button"
                      role="menuitem"
                      onClick={() => dispatchWelcomeAction("folder", folder.name)}
                      className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-left text-neutral-300 hover:bg-white/10"
                    >
                      <FolderOpen size={14} aria-hidden="true" />
                      <span className="truncate">{folder.name}</span>
                    </button>
                  ))}
                  <button type="button" role="menuitem" onClick={() => dispatchWelcomeAction("tab", "design-systems")} className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-left text-neutral-300 hover:bg-white/10">
                    <LayoutGrid size={14} aria-hidden="true" />
                    <span>{t("welcome.nav.designSystems")}</span>
                  </button>
                  <button type="button" role="menuitem" onClick={() => dispatchWelcomeAction("tab", "shortcuts")} className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-left text-neutral-300 hover:bg-white/10">
                    <Keyboard size={14} aria-hidden="true" />
                    <span>{t("welcome.nav.shortcuts")}</span>
                  </button>
                </div>
                <details className="welcome-mobile-menu-disclosure">
                  <summary>{t("welcome.menu.sortAndView")}</summary>
                  <div className="welcome-mobile-menu-section flex flex-col gap-0.5">
                  {[
                    ["updatedAt", "welcome.sort.lastModified"],
                    ["oldest", "welcome.sort.oldestModified"],
                    ["nameAsc", "welcome.sort.nameAsc"],
                    ["nameDesc", "welcome.sort.nameDesc"],
                  ].map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="menuitem"
                      onClick={() => dispatchWelcomeAction("sort", value)}
                      className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-left text-neutral-300 hover:bg-white/10"
                    >
                      <Clock3 size={14} aria-hidden="true" />
                      <span>{t(label)}</span>
                    </button>
                  ))}
                  <div className="flex gap-1 px-1 py-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => dispatchWelcomeAction("view", "grid")}
                      className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg text-neutral-300 hover:bg-white/10"
                    >
                      <LayoutGrid size={14} aria-hidden="true" />
                      <span>{t("welcome.view.grid")}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => dispatchWelcomeAction("view", "list")}
                      className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg text-neutral-300 hover:bg-white/10"
                    >
                      <List size={14} aria-hidden="true" />
                      <span>{t("welcome.view.list")}</span>
                    </button>
                  </div>
                  </div>
                </details>
                <div className="my-1.5" role="separator" />
                <details className="welcome-mobile-menu-disclosure">
                  <summary>{t("welcome.menu.import")}</summary>
                  <div className="welcome-mobile-menu-section flex flex-col gap-0.5">
                    <button type="button" role="menuitem" onClick={() => dispatchWelcomeAction("open-file")} className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-left text-neutral-300 hover:bg-white/10">
                      <FolderOpen size={14} aria-hidden="true" />
                      <span>{t("welcome.actions.openLocal")}</span>
                    </button>
                    <button type="button" role="menuitem" onClick={() => dispatchWelcomeAction("import-figma")} className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-left text-neutral-300 hover:bg-white/10">
                      <File size={14} aria-hidden="true" />
                      <span>{t("welcome.actions.importFigma")}</span>
                    </button>
                    <button type="button" role="menuitem" onClick={() => dispatchWelcomeAction("import-browser")} className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-left text-neutral-300 hover:bg-white/10">
                      <FolderOpen size={14} aria-hidden="true" />
                      <span>{t("welcome.actions.importBrowser")}</span>
                    </button>
                    <button type="button" role="menuitem" onClick={() => dispatchWelcomeAction("recreate-screenshot")} className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-left text-neutral-300 hover:bg-white/10">
                      <Image size={14} aria-hidden="true" />
                      <span>{t("welcome.actions.recreateScreenshot")}</span>
                    </button>
                  </div>
                </details>
              </>
            ) : null}
            {documents.map((document) => {
              const active = document.id === activeId;
              const label = documentLabel(document, active, fileName);
              const dirty = active ? isDirty : document.isDirty;
              return (
                <div
                  key={document.id}
                  role="group"
                  aria-label={label}
                  className="flex items-center gap-1 rounded-lg hover:bg-white/10"
                >
                  <button
                    type="button"
                    aria-current={active && !welcomeOpen ? "page" : undefined}
                    onClick={() => {
                      switchDocument(document.id);
                      setMobileMenuOpen(false);
                    }}
                    className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 text-left text-neutral-200 focus-visible:outline focus-visible:outline-[#a7ffd4]"
                  >
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    {showUnsavedIndicator && dirty ? (
                      <span
                        role="img"
                        aria-label={t("canvasTabs.unsaved")}
                        className="size-1.5 shrink-0 rounded-full border border-amber-400"
                      />
                    ) : null}
                    {active && !welcomeOpen ? (
                      <span aria-hidden="true" className="text-[#a7ffd4]">
                        ✓
                      </span>
                    ) : null}
                  </button>
                  <EditorTooltip title={t("canvasTabs.close")} className="shrink-0">
                  <button
                    type="button"
                    aria-label={`${t("canvasTabs.close")}: ${label}`}
                    title={t("canvasTabs.close")}
                    onClick={(e) => {
                      e.stopPropagation();
                      closeDocument(document.id, () => {
                        if (autoSave) return true;
                        void confirmAction({
                          title: t("editor.exit.confirmTitle"),
                          body: t("editor.exit.confirmBody"),
                          testId: "confirm-close-tab",
                        }).then((confirmed) => { if (confirmed) closeDocument(document.id, () => true); });
                        return false;
                      });
                      setMobileMenuOpen(false);
                    }}
                    className="mr-1 flex size-8 [@media(pointer:coarse)]:size-10 [@media(pointer:coarse)]:min-w-[40px] [@media(pointer:coarse)]:min-h-[40px] shrink-0 items-center justify-center rounded-lg text-neutral-400 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-[#a7ffd4]"
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                  </EditorTooltip>
                </div>
              );
            })}
            <div className="my-1" role="separator" />
            <button
              type="button"
              onClick={() => {
                newVooProject();
                setMobileMenuOpen(false);
              }}
              className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 text-left text-neutral-200 hover:bg-white/10 focus-visible:outline focus-visible:outline-[#a7ffd4]"
            >
              <Plus size={14} aria-hidden="true" />
              {t("canvasTabs.new")}
            </button>
          </div>
        ) : null}
      </div>
    </>
  );
}

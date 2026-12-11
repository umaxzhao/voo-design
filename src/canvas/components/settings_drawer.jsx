import PropTypes from "prop-types";
import { Suspense, lazy, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconClose } from "../icons.jsx";
import { useI18n } from "../use_i18n.js";
import LazyModule from "./lazy_module.jsx";
import SettingsGeneral from "./settings_general.jsx";
import SettingsShortcuts from "./settings_shortcuts.jsx";
import { SETTINGS_LAZY_TABS } from "./settings_lazy_tabs.js";
import { SETTINGS_TABS as TABS } from "./settings_tabs.js";
import { useLocalService } from "./agent-panel/use_local_service.js";
import { useModalFocus } from "./use_modal_focus.js";
import EditorTooltip from "./editor_tooltip.jsx";

function SettingsTabSkeleton() {
  const { t } = useI18n();
  return (
    <div
      role="status"
      aria-label={t("common.loading")}
      data-testid="settings-tab-skeleton"
      className="flex flex-col gap-3"
    >
      <div className="h-24 animate-pulse rounded-2xl bg-white/[0.04]" />
      <div className="h-40 animate-pulse rounded-2xl bg-white/[0.04]" />
    </div>
  );
}

function normalizeInitialTab(tabId) {
  if (tabId === "local-models") return "providers";
  if (tabId === "mcp" || tabId === "skills") return "mcp-skills";
  return TABS.some((tab) => tab.id === tabId) ? tabId : "general";
}

export default function SettingsDrawer({
  open = false,
  onClose,
  initialTab = "general",
}) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState(() => normalizeInitialTab(initialTab));
  const [aiModelsSection, setAiModelsSection] = useState(
    initialTab === "local-models" ? "local" : null,
  );
  const dialogRef = useRef(null);
  const mainRef = useRef(null);
  const tabsId = useId();
  const service = useLocalService();
  useModalFocus({ open, dialogRef, onClose });

  // Sync initialTab when modal opens
  useEffect(() => {
    if (open && initialTab) {
      setActiveTab(normalizeInitialTab(initialTab));
      setAiModelsSection(initialTab === "local-models" ? "local" : null);
    }
  }, [open, initialTab]);

  // Reset content scroll position when switching categories
  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  if (!open) return null;

  const activeTabDef = TABS.find((tab) => tab.id === activeTab);
  const tabLabel = (tab) => t(tab.labelKey);
  const activeLabel = tabLabel(activeTabDef);
  // The Local CLI wizard lives outside the drawer: close, then ask the app to open it.
  const openWizard = () => {
    onClose?.();
    window.dispatchEvent(new CustomEvent("voo:open-onboarding"));
  };
  const title = t("settings.drawerTitle");
  const lazyTab = (tabId, componentProps) => (
    <LazyModule
      key={tabId}
      loader={SETTINGS_LAZY_TABS[tabId]}
      fallback={<SettingsTabSkeleton />}
      componentProps={componentProps}
    />
  );

  return createPortal(
    <div
      role="presentation"
      className="editor-settings-overlay fixed inset-0 z-[120] flex items-center justify-center bg-black/70 backdrop-blur-sm"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose?.();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-label={title}
        data-testid="settings-drawer"
        className="relative flex h-[min(760px,90dvh)] max-h-full w-full max-w-[1040px] flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#161616] text-neutral-200 shadow-panel"
      >
        <EditorTooltip title={t("settings.closeHint")}>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            title={t("settings.closeHint")}
            className="absolute right-4 top-4 z-10 flex size-8 items-center justify-center rounded-lg bg-white/[0.04] text-neutral-400 outline-none transition-colors hover:bg-white/[0.08] hover:text-neutral-200 focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
          >
            <IconClose size={15} />
          </button>
        </EditorTooltip>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav
            aria-label={t("settings.categories")}
            className="mx-2.5 mt-2.5 grid shrink-0 grid-cols-2 gap-1 rounded-2xl bg-[#121212] p-2 pr-12 md:my-3 md:ml-3 md:mr-0 md:flex md:w-56 md:flex-col md:rounded-2xl md:bg-[#121212] md:p-2.5"
          >
            <div role="tablist" aria-label={t("settings.categories")} className="contents">
              {TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={`${tabsId}-${tab.id}`}
                    aria-controls={`${tabsId}-panel`}
                    tabIndex={active ? 0 : -1}
                    aria-current={active ? "page" : undefined}
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    onKeyDown={(event) => {
                      const direction = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
                      if (!direction && event.key !== "Home" && event.key !== "End") return;
                      event.preventDefault();
                      const index = TABS.findIndex((candidate) => candidate.id === tab.id);
                      const next = event.key === "Home" ? TABS[0] : event.key === "End" ? TABS.at(-1) : TABS[(index + direction + TABS.length) % TABS.length];
                      setActiveTab(next.id);
                      document.getElementById(`${tabsId}-${next.id}`)?.focus();
                    }}
                    className={`flex h-10 min-w-0 items-center justify-start gap-2.5 rounded-xl border px-3 text-xs outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40 ${active ? "border-white/20 bg-white/[0.1] font-medium text-neutral-100" : "border-transparent text-neutral-400 hover:bg-white/[0.05] hover:text-neutral-200"}`}
                  >
                    <Icon size={15} className="shrink-0" />
                    <span className="truncate">{tabLabel(tab)}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          <div
            ref={mainRef}
            role="tabpanel"
            id={`${tabsId}-panel`}
            aria-labelledby={`${tabsId}-${activeTab}`}
            className="no-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 md:px-7 md:py-6"
          >
            <div className="mx-auto flex w-full max-w-[680px] flex-col gap-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3 pr-10">
                <h2 className="text-[15px] font-medium text-neutral-100">{activeLabel}</h2>
                {activeTab === "providers" && (service.native || service.available) && (
                  <button
                    type="button"
                    onClick={openWizard}
                    className="rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs text-neutral-200 outline-none transition-colors hover:bg-white/[0.1] focus-visible:ring-1 focus-visible:ring-[#a7ffd4]/40"
                  >
                    {t("titlebar.cliWizard")}
                  </button>
                )}
              </div>
              {activeTab === "providers" &&
                lazyTab("providers", { initialSection: aiModelsSection })}
              {activeTab === "remote-server" && lazyTab("remote-server")}
              {activeTab === "assistant" && lazyTab("assistant")}
              {activeTab === "general" && <SettingsGeneral />}
              {activeTab === "design-systems" && lazyTab("design-systems")}
              {activeTab === "mcp-skills" &&
                lazyTab("mcp-skills", {
                  initialSection: initialTab === "skills" ? "skills" : "mcp",
                })}
              {activeTab === "shortcuts" && <SettingsShortcuts asSection={false} />}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

SettingsDrawer.propTypes = {
  open: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  initialTab: PropTypes.string,
};

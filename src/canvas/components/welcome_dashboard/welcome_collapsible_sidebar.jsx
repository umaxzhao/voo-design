import React, { useEffect, useRef } from "react";
import PropTypes from "prop-types";
import { AlignLeft, X } from "lucide-react";
import { WelcomeSidebar } from "./welcome_sidebar.jsx";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

export function WelcomeCollapsibleSidebar({
  t,
  sidebarToggleRef,
  sidebarExpanded,
  sidebarIsNarrow,
  toggleSidebar,
  closeSidebar,
  searchQuery,
  setSearchQuery,
  activeTab,
  setActiveTab,
  activeFolder,
  setActiveFolder,
  folders,
  creatingFolder,
  setCreatingFolder,
  folderName,
  setFolderName,
  folderError,
  setFolderError,
  handleCreateFolder,
  handleDeleteFolder,
}) {
  const drawerRef = useRef(null);
  const wasExpandedRef = useRef(false);
  const drawerOpen = sidebarIsNarrow && sidebarExpanded;

  useEffect(() => {
    if (drawerOpen) {
      wasExpandedRef.current = true;
      const drawer = drawerRef.current;
      const focusables = drawer
        ? Array.from(drawer.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
            (element) => element.getClientRects().length > 0,
          )
        : [];
      const firstContent = focusables.find(
        (element) => element !== sidebarToggleRef?.current,
      );
      (firstContent ?? focusables[0])?.focus();
      return;
    }
    if (!sidebarIsNarrow && sidebarExpanded) {
      wasExpandedRef.current = false;
      return;
    }
    // Closing the drawer returns focus to the control that opened it.
    if (wasExpandedRef.current) {
      wasExpandedRef.current = false;
      sidebarToggleRef?.current?.focus();
    }
  }, [drawerOpen, sidebarExpanded, sidebarIsNarrow, sidebarToggleRef]);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const drawer = drawerRef.current;
    if (!drawer) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        // A folder context menu opened from the drawer owns Escape first.
        if (document.querySelector('[data-testid="sidebar-folder-menu"]')) return;
        event.preventDefault();
        closeSidebar();
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = Array.from(drawer.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
        (element) => element.getClientRects().length > 0,
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !drawer.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !drawer.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    drawer.addEventListener("keydown", handleKeyDown);
    return () => drawer.removeEventListener("keydown", handleKeyDown);
  }, [closeSidebar, drawerOpen]);

  const toggleButton = (
    <button
      ref={sidebarToggleRef}
      type="button"
      data-testid="welcome-sidebar-toggle"
      aria-label={t("welcome.sidebar.toggle")}
      aria-expanded={drawerOpen}
      aria-controls="welcome-sidebar"
      onClick={toggleSidebar}
      className={
        drawerOpen
          ? "flex size-11 items-center justify-center rounded-full bg-neutral-900/90 text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4] cursor-pointer"
          : "welcome-sidebar-toggle-btn absolute left-3 top-3 z-30 flex size-11 items-center justify-center rounded-full bg-neutral-900/90 text-neutral-300 shadow-pop backdrop-blur-md transition-colors hover:bg-neutral-800 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4] cursor-pointer"
      }
    >
      {drawerOpen ? (
        <X size={18} aria-hidden="true" />
      ) : (
        <AlignLeft size={16} aria-hidden="true" />
      )}
    </button>
  );

  return (
    <>
      {sidebarIsNarrow && !drawerOpen && toggleButton}

      {/* Narrow Screen Overlay Backdrop */}
      {drawerOpen && (
        <div
          data-testid="welcome-sidebar-backdrop"
          onClick={closeSidebar}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm"
        />
      )}

      {/* Sidebar: always visible on desktop, overlay drawer on narrow screens */}
      <div
        ref={drawerRef}
        className={
          sidebarIsNarrow
            ? drawerOpen
              ? "welcome-sidebar-drawer absolute inset-y-0 left-0 z-50 flex w-[min(20rem,calc(100vw-3rem))] flex-col bg-black shadow-panel"
              : "hidden"
            : "flex shrink-0"
        }
        role={drawerOpen ? "dialog" : undefined}
        aria-modal={drawerOpen ? "true" : undefined}
        aria-label={drawerOpen ? t("welcome.sidebar.navLabel") : undefined}
      >
        {drawerOpen && (
          <div className="flex h-14 shrink-0 items-center gap-2 border-b border-white/[0.06] px-2">
            {toggleButton}
            <span className="truncate text-xs font-semibold text-neutral-300">
              {t("welcome.sidebar.navLabel")}
            </span>
          </div>
        )}
        <div className={sidebarIsNarrow ? "min-h-0 flex-1 overflow-y-auto overscroll-contain" : "contents"}>
          <WelcomeSidebar
            t={t}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            activeTab={activeTab}
            setActiveTab={(tab) => {
              setActiveTab(tab);
              if (sidebarIsNarrow) closeSidebar();
            }}
            activeFolder={activeFolder}
            setActiveFolder={(folder) => {
              setActiveFolder(folder);
              if (sidebarIsNarrow) closeSidebar();
            }}
            folders={folders}
            creatingFolder={creatingFolder}
            setCreatingFolder={setCreatingFolder}
            folderName={folderName}
            setFolderName={setFolderName}
            folderError={folderError}
            setFolderError={setFolderError}
            handleCreateFolder={handleCreateFolder}
            handleDeleteFolder={handleDeleteFolder}
            onClose={() => {
              if (sidebarIsNarrow) closeSidebar();
            }}
          />
        </div>
      </div>
    </>
  );
}

WelcomeCollapsibleSidebar.propTypes = {
  t: PropTypes.func.isRequired,
  sidebarToggleRef: PropTypes.object,
  sidebarExpanded: PropTypes.bool.isRequired,
  sidebarIsNarrow: PropTypes.bool.isRequired,
  toggleSidebar: PropTypes.func.isRequired,
  closeSidebar: PropTypes.func.isRequired,
  searchQuery: PropTypes.string.isRequired,
  setSearchQuery: PropTypes.func.isRequired,
  activeTab: PropTypes.string.isRequired,
  setActiveTab: PropTypes.func.isRequired,
  activeFolder: PropTypes.any,
  setActiveFolder: PropTypes.func.isRequired,
  folders: PropTypes.array.isRequired,
  creatingFolder: PropTypes.bool.isRequired,
  setCreatingFolder: PropTypes.func.isRequired,
  folderName: PropTypes.string.isRequired,
  setFolderName: PropTypes.func.isRequired,
  folderError: PropTypes.string,
  setFolderError: PropTypes.func.isRequired,
  handleCreateFolder: PropTypes.func.isRequired,
  handleDeleteFolder: PropTypes.func.isRequired,
};

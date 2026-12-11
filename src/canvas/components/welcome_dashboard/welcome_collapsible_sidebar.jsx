import React, { useEffect, useRef } from "react";
import PropTypes from "prop-types";
import { AlignLeft } from "lucide-react";
import { WelcomeSidebar } from "./welcome_sidebar.jsx";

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
  const restoreFocusRef = useRef(false);
  const showToggleButton = sidebarIsNarrow && !sidebarExpanded;

  useEffect(() => {
    if (showToggleButton && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      sidebarToggleRef?.current?.focus();
    }
  }, [showToggleButton, sidebarToggleRef]);

  // The narrow drawer is the desktop sidebar floating over the page, so it
  // keeps the same focus contract as a dialog: focus moves inside on open,
  // Tab cycles there, and Escape/backdrop/navigation return focus to the toggle.
  useEffect(() => {
    if (!sidebarIsNarrow || !sidebarExpanded) return undefined;
    const drawer = drawerRef.current;
    if (!drawer) return undefined;
    const focusableSelector = [
      "a[href]",
      "button:not([disabled])",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      '[tabindex]:not([tabindex="-1"])',
    ].join(",");
    const focusableElements = () => Array.from(drawer.querySelectorAll(focusableSelector))
      .filter((element) => element.getClientRects().length > 0);
    focusableElements()[0]?.focus();
    const trapFocus = (event) => {
      if (event.key !== "Tab") return;
      const elements = focusableElements();
      if (!elements.length) return;
      const first = elements[0];
      const last = elements[elements.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !drawer.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !drawer.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", trapFocus);
    return () => document.removeEventListener("keydown", trapFocus);
  }, [sidebarIsNarrow, sidebarExpanded]);

  const dismissNarrowSidebar = () => {
    restoreFocusRef.current = true;
    closeSidebar();
  };

  return (
    <>
      {/* Floating Circular Sidebar Toggle Button — mobile/narrow collapsed state only */}
      {showToggleButton && (
        <button
          ref={sidebarToggleRef}
          type="button"
          data-testid="welcome-sidebar-toggle"
          aria-label={t("welcome.sidebar.toggle")}
          aria-expanded={sidebarExpanded}
          aria-controls="welcome-sidebar"
          onClick={toggleSidebar}
          className="welcome-sidebar-toggle-btn absolute left-3 top-3 z-30 flex size-11 items-center justify-center rounded-full bg-neutral-900/90 text-neutral-300 shadow-pop backdrop-blur-md transition-colors hover:bg-neutral-800 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a7ffd4] cursor-pointer"
        >
          <AlignLeft size={16} />
        </button>
      )}

      {/* Narrow Screen Overlay Backdrop */}
      {sidebarIsNarrow && sidebarExpanded && (
        <div
          data-testid="welcome-sidebar-backdrop"
          onClick={dismissNarrowSidebar}
          className="absolute inset-0 z-40 bg-black/60 backdrop-blur-sm"
        />
      )}

      {/* Sidebar: always visible on desktop, overlay drawer on narrow screens */}
      <div
        ref={drawerRef}
        className={`${
          sidebarIsNarrow
            ? sidebarExpanded
              ? "welcome-sidebar-drawer absolute inset-y-0 left-0 z-50 flex w-72 max-w-full flex-col shadow-panel"
              : "hidden"
            : "flex shrink-0"
        }`}
      >
        <WelcomeSidebar
          t={t}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          activeTab={activeTab}
          setActiveTab={(tab) => {
            setActiveTab(tab);
            if (sidebarIsNarrow) dismissNarrowSidebar();
          }}
          activeFolder={activeFolder}
          setActiveFolder={(folder) => {
            setActiveFolder(folder);
            if (sidebarIsNarrow) dismissNarrowSidebar();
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
            if (sidebarIsNarrow) dismissNarrowSidebar();
          }}
        />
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

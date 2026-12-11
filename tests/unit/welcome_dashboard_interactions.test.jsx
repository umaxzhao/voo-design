import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { WelcomeSidebar } from "../../src/canvas/components/welcome_dashboard/welcome_sidebar.jsx";
import { WelcomeFileCollection } from "../../src/canvas/components/welcome_dashboard/welcome_file_collection.jsx";
import { WelcomeFileContextMenu } from "../../src/canvas/components/welcome_dashboard/welcome_file_context_menu.jsx";

const t = (key) => key;
const noop = () => {};

/** Walk a React element tree (invoking function components with no hooks when needed). */
function findElements(node, predicate, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const child of node) findElements(child, predicate, out);
    return out;
  }
  if (predicate(node)) out.push(node);
  if (node.props?.children) findElements(node.props.children, predicate, out);
  return out;
}

describe("welcome dashboard interactions", () => {
  describe("WelcomeSidebar folder and tab navigation", () => {
    it("highlights only the active project folder (not Recents) and exposes id=welcome-sidebar", () => {
      const html = renderToStaticMarkup(
        <WelcomeSidebar
          t={t}
          searchQuery=""
          setSearchQuery={noop}
          activeTab="folder"
          setActiveTab={noop}
          activeFolder="NBA"
          setActiveFolder={noop}
          folders={[
            { id: "f1", name: "NBA" },
            { id: "f2", name: "Test" },
          ]}
          creatingFolder={false}
          setCreatingFolder={noop}
          folderName=""
          setFolderName={noop}
          folderError=""
          setFolderError={noop}
          handleCreateFolder={noop}
          handleDeleteFolder={noop}
        />,
      );

      expect(html).toContain('id="welcome-sidebar"');
      // Only one active highlight class (on NBA), not on Recents
      const activeMatches = html.match(/bg-neutral-800\/90 text-white/g) || [];
      expect(activeMatches).toHaveLength(1);
    });
  });

  describe("WelcomeFileCollection folder view, empty state, and menu mutual exclusion", () => {
    const baseProps = {
      t,
      items: [],
      mode: "grid",
      tabType: "folder",
      activeTab: "folder",
      activeFolder: "NBA",
      fileList: [],
      menuRef: { current: null },
      sortBy: "updatedAt",
      setSortBy: noop,
      sortMenuOpen: false,
      setSortMenuOpen: noop,
      viewMode: "grid",
      setViewMode: noop,
      searchQuery: "",
      activeMenuId: null,
      setActiveMenuId: noop,
      folders: [{ id: "f1", name: "NBA" }],
      handleRestore: noop,
      handleDeletePermanently: noop,
      handleOpenRecent: noop,
      handleOpenLocal: noop,
      handleToggleStar: noop,
      handleMoveToFolder: noop,
      handleStartRename: noop,
      handleDuplicate: noop,
      handleMoveToTrash: noop,
    };

    it("renders the active folder name as heading and an empty state when the folder has no files", () => {
      const html = renderToStaticMarkup(<WelcomeFileCollection {...baseProps} />);
      expect(html).toContain(">NBA</h2>");
      expect(html).not.toContain("welcome.nav.recents");
      expect(html).toContain("welcome.empty.folder");
      expect(html).toContain("welcome.empty.folderDesc");
    });

    it("closes active file context menu when opening the sort dropdown", () => {
      const setActiveMenuId = vi.fn();
      const setSortMenuOpen = vi.fn();
      const tree = WelcomeFileCollection({
        ...baseProps,
        activeMenuId: "file-1",
        setActiveMenuId,
        setSortMenuOpen,
      });
      const sortBtn = findElements(
        tree,
        (el) => el.type === "button" && el.props?.["aria-haspopup"] === "menu",
      )[0];
      expect(sortBtn).toBeTruthy();
      sortBtn.props.onClick();
      expect(setActiveMenuId).toHaveBeenCalledWith(null);
      expect(setSortMenuOpen).toHaveBeenCalledWith(true);
    });

    it("keeps the list-row star and more actions at the 24px target size", () => {
      const item = { id: "file-1", name: "Poster.voo", updatedAt: Date.now(), category: "Design" };
      const tree = WelcomeFileCollection({
        ...baseProps,
        mode: "list",
        activeTab: "recents",
        activeFolder: "",
        items: [item],
        fileList: [item],
      });
      const titled = findElements(
        tree,
        (el) => el.type === "button" && typeof el.props?.title === "string",
      );
      for (const title of ["welcome.actions.star", "welcome.actions.more"]) {
        const button = titled.find((el) => el.props.title === title);
        expect(button, title).toBeTruthy();
        const classes = String(button.props.className).split(/\s+/);
        // WCAG 2.5.8: a 13-14px icon needs 6px of padding on each side to reach 24px.
        expect(classes, title).toContain("p-1.5");
      }
    });

    it("opens the action menu instead of auto-restoring when clicking a trashed file card", () => {
      const handleRestore = vi.fn();
      const setActiveMenuId = vi.fn();
      const setSortMenuOpen = vi.fn();
      const trashedItem = { id: "trash-1", name: "Deleted.voo", updatedAt: Date.now() };
      const tree = WelcomeFileCollection({
        ...baseProps,
        tabType: "trash",
        activeTab: "trash",
        activeFolder: null,
        items: [trashedItem],
        fileList: [trashedItem],
        handleRestore,
        setActiveMenuId,
        setSortMenuOpen,
      });
      const cardBtn = findElements(
        tree,
        (el) => el.type === "button" && el.props?.["aria-label"] === "Deleted.voo",
      )[0];
      expect(cardBtn).toBeTruthy();
      cardBtn.props.onClick();
      expect(handleRestore).not.toHaveBeenCalled();
      expect(setSortMenuOpen).toHaveBeenCalledWith(false);
      expect(setActiveMenuId).toHaveBeenCalledWith("trash-1");
    });
  });

  describe("WelcomeFileContextMenu closes on open actions", () => {
    it("invokes onClose when clicking openFile or openLocal", () => {
      const onClose = vi.fn();
      const handleOpenRecent = vi.fn();
      const handleOpenLocal = vi.fn();
      const item = { id: "f1", name: "Design1.voo", folder: null };
      const tree = WelcomeFileContextMenu({
        t,
        item,
        isTrash: false,
        folders: [],
        handleRestore: noop,
        handleDeletePermanently: noop,
        handleOpenRecent,
        handleOpenLocal,
        handleToggleStar: noop,
        handleMoveToFolder: noop,
        handleStartRename: noop,
        handleDuplicate: noop,
        handleMoveToTrash: noop,
        onClose,
      });
      const menuButtons = findElements(
        tree,
        (el) => el.type === "button" && el.props?.role === "menuitem",
      );
      // First two items are openFile and openLocal
      menuButtons[0].props.onClick();
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(handleOpenRecent).toHaveBeenCalledWith(item);

      menuButtons[1].props.onClick({});
      expect(onClose).toHaveBeenCalledTimes(2);
      expect(handleOpenLocal).toHaveBeenCalledTimes(1);
    });
  });
});

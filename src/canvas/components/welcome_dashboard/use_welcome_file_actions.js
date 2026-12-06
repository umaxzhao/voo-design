import { useState } from "react";
import { useI18n } from "../../use_i18n.js";
import { changeWelcomeTrash } from "./welcome-trash-actions.js";
import { useDesignStore } from "../../../store/design_store.js";
import {
  renameRecentFile,
  addRecentFile,
  emptyTrash,
  syncRecentFile,
} from "../../store/recent_files.js";
import { folderOfFile, setFileFolder } from "../../store/file_folders.js";
import { workspaceStorage } from "../../../services/workspace_storage.js";

/** File item mutation state and handlers: star, folder move, rename, duplicate, trash. */
export function useWelcomeFileActions({ reloadFiles, setActiveMenuId }) {
  const { t } = useI18n();
  const reportFailure = (error) =>
    window.alert(
      t("welcome.files.actionFailed", {
        reason: error?.message || String(error),
      }),
    );
  const [renameItem, setRenameItem] = useState(null);
  const [renameInput, setRenameInput] = useState("");
  const [confirmEmptyTrashOpen, setConfirmEmptyTrashOpen] = useState(false);

  const handleToggleStar = async (e, id) => {
    e?.stopPropagation?.();
    try {
      const result = await workspaceStorage.toggleStar(id);
      if (!result?.ok) return;
      syncRecentFile(id, { starred: Boolean(result.starred) });
    } catch (err) {
      console.warn("[VOO] workspaceStorage.toggleStar error:", err);
      return;
    }
    await reloadFiles();
    setActiveMenuId(null);
  };

  const handleMoveToFolder = async (e, id, folderName) => {
    e?.stopPropagation?.();
    try {
      const res = await workspaceStorage.moveToFolder(id, folderName || null);
      if (!res?.ok) {
        console.warn("[VOO] moveToFolder failed:", res?.error);
        reportFailure(new Error(res?.error || "move-failed"));
        return;
      }
      const movedFile = res.file;
      setFileFolder(id, null);
      setFileFolder(movedFile?.id || id, folderName || null);
      syncRecentFile(id, {
        ...(movedFile?.id
          ? { id: movedFile.id, path: movedFile.path || null }
          : {}),
        folder: folderName || null,
      });
    } catch (err) {
      console.warn("[VOO] workspaceStorage.moveToFolder error:", err);
      reportFailure(err);
      return;
    } finally {
      setActiveMenuId(null);
    }
    await reloadFiles();
  };

  const handleStartRename = (e, item) => {
    e.stopPropagation();
    setRenameItem(item);
    setRenameInput((item.name || "").replace(/\.voo$/i, ""));
    setActiveMenuId(null);
  };

  const handleConfirmRename = async () => {
    if (renameItem && renameInput.trim()) {
      const cleanName = renameInput.trim();
      const formattedName = cleanName.endsWith(".voo")
        ? cleanName
        : `${cleanName}.voo`;
      const previousFolder =
        folderOfFile(renameItem.id) || renameItem.folder || null;
      try {
        const res = await workspaceStorage.renameFile(
          renameItem.id,
          formattedName,
        );
        if (!res?.ok) throw new Error(res?.error || "rename-failed");
        const currentStore = useDesignStore.getState();
        // If currently open in canvas, update canvas filePath and fileName in designStore
        if (
          renameItem.path &&
          currentStore.filePath &&
          currentStore.filePath === renameItem.path
        ) {
          const newPath =
            res?.file?.path ||
            res?.newPath ||
            (renameItem.path.includes("/")
              ? renameItem.path.replace(/[^/]+$/, formattedName)
              : renameItem.path.replace(/[^\\]+$/, formattedName));
          currentStore.setFilePath?.(newPath);
          currentStore.setFileName?.(formattedName);
        } else if (
          (!renameItem.path || !currentStore.filePath) &&
          currentStore.fileName === renameItem.name
        ) {
          currentStore.setFileName?.(formattedName);
        }
        renameRecentFile(renameItem.id, formattedName);
        const renamed = res?.file;
        const nextId = renamed?.id || res?.newPath || renameItem.id;
        if (nextId !== renameItem.id) {
          setFileFolder(renameItem.id, null);
          setFileFolder(nextId, previousFolder);
        }
        syncRecentFile(formattedName, {
          id: nextId,
          path: renamed?.path || res?.newPath || null,
          folder: previousFolder,
        });
      } catch (err) {
        console.warn("[VOO] workspaceStorage.renameFile error:", err);
        reportFailure(err);
        return;
      }
      await reloadFiles();
    }
    setRenameItem(null);
    setRenameInput("");
  };

  const handleDuplicate = async (e, id) => {
    e.stopPropagation();
    try {
      const source = (
        await workspaceStorage.scanFiles({ includeTrashed: true })
      ).find((file) => file.id === id || file.path === id);
      if (!source) return;
      const bytes = await workspaceStorage.readFileBytes(source.id);
      const baseName = (source.name || "Untitled.voo")
        .replace(/\.voo$/i, "")
        .replace(/\s+/gu, "");
      let copyName = `${baseName} Copy.voo`;
      const names = new Set(
        (await workspaceStorage.scanFiles({ includeTrashed: true })).map(
          (file) => file.name,
        ),
      );
      for (let suffix = 2; names.has(copyName); suffix += 1)
        copyName = `${baseName}Copy${suffix}.voo`;
      const copied = await workspaceStorage.writeFileBytes(copyName, bytes, {
        category: source.category,
        preview: source.preview,
      });
      if (!copied?.ok) {
        reportFailure(new Error(copied?.error || "duplicate-failed"));
        return;
      }
      let finalFile = copied;
      if (source.folder) {
        const moved = await workspaceStorage.moveToFolder(
          copied.id || copyName,
          source.folder,
        );
        if (moved?.ok && moved.file) {
          finalFile = { ...copied, ...moved.file };
          setFileFolder(finalFile.id || copyName, source.folder);
        }
      }
      addRecentFile({
        name: finalFile.name || copyName,
        path: finalFile.path || null,
        category: finalFile.category || source.category,
        preview: finalFile.preview || source.preview || null,
        size: finalFile.size || bytes.byteLength,
        isDraft: false,
      });
      syncRecentFile(finalFile.name || copyName, {
        id: finalFile.id || copyName,
        name: finalFile.name || copyName,
        path: finalFile.path || null,
        size: finalFile.size || bytes.byteLength,
        category: finalFile.category || source.category,
        preview: finalFile.preview || source.preview || null,
        folder: source.folder || null,
        isDraft: false,
      });
      await reloadFiles();
    } catch (err) {
      console.warn("[VOO] workspace file duplication failed:", err);
      reportFailure(err);
    }
    setActiveMenuId(null);
  };

  const handleMoveToTrash = async (e, id) => {
    e?.stopPropagation?.();
    try {
      await changeWelcomeTrash("moveToTrash", id);
    } catch (err) {
      console.error("[VOO] workspaceStorage.moveToTrash error:", err);
      reportFailure(err);
      return;
    }
    await reloadFiles();
    setActiveMenuId(null);
  };

  const handleRestore = async (e, id) => {
    e?.stopPropagation?.();
    try {
      await changeWelcomeTrash("restoreFromTrash", id);
    } catch (err) {
      console.error("[VOO] workspaceStorage.restoreFromTrash error:", err);
      reportFailure(err);
      return;
    }
    await reloadFiles();
    setActiveMenuId(null);
  };

  const handleDeletePermanently = async (e, id) => {
    e?.stopPropagation?.();
    try {
      await changeWelcomeTrash("deletePermanently", id);
    } catch (err) {
      console.error("[VOO] workspaceStorage.deletePermanently error:", err);
      reportFailure(err);
      return;
    }
    await reloadFiles();
    setActiveMenuId(null);
  };

  const handleEmptyTrash = async () => {
    try {
      const result = await workspaceStorage.emptyTrash();
      if (!result?.ok) throw new Error(result?.error || "operation_failed");
      emptyTrash();
    } catch (err) {
      console.error("[VOO] workspaceStorage.emptyTrash error:", err);
      reportFailure(err);
      return;
    }
    setConfirmEmptyTrashOpen(false);
    await reloadFiles();
  };

  return {
    renameItem,
    setRenameItem,
    renameInput,
    setRenameInput,
    confirmEmptyTrashOpen,
    setConfirmEmptyTrashOpen,
    handleToggleStar,
    handleMoveToFolder,
    handleStartRename,
    handleConfirmRename,
    handleDuplicate,
    handleMoveToTrash,
    handleRestore,
    handleDeletePermanently,
    handleEmptyTrash,
  };
}

import { useEffect } from "react";
import { useDesignStore } from "../../../store/design_store.js";
import {
  createDiskChangeWatcher,
  reloadDocumentFromDisk,
} from "../../store/project_io.js";

/**
 * Watches the file behind the open document. When another window changes it,
 * the same reload prompt used by the save path asks whether to reload (and
 * drop local edits) or keep them.
 */
export function useDiskChangeWatch() {
  const filePath = useDesignStore((state) => state.filePath);
  const fileHandle = useDesignStore((state) => state.fileHandle);
  useEffect(() => {
    if (!filePath && !fileHandle) return undefined;
    const watcher = createDiskChangeWatcher({
      onExternalChange: async () => {
        try {
          await reloadDocumentFromDisk();
        } catch (error) {
          console.warn("[VOO] Reload after external change failed:", error);
        }
      },
    });
    watcher.start();
    return () => watcher.stop();
  }, [filePath, fileHandle]);
}

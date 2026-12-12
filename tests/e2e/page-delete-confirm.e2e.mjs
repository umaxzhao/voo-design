// Deleting a dirty page asks in-app: Escape keeps it, confirm deletes it.
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page, tool }) => {
  const pageIds = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const before = useDesignStore.getState().editingNodeIds.slice();
    useDesignStore.getState().addEditorPage({ label: "Second" });
    const state = useDesignStore.getState();
    const ids = [...new Set([...before, ...state.editingNodeIds])];
    // The product refuses to delete the last page, so keep both pages open.
    useDesignStore.setState({ editingNodeIds: ids });
    return { ids, target: state.editingNodeId };
  });
  await page.waitForTimeout(600);
  await page.evaluate(async () => {
    const tools = await import("/src/canvas/agent/canvas_tools.js");
    await tools.executeCanvasTool("create_shape", { kind: "rect", x: 5, y: 5, width: 10, height: 10, fill: "#ff0000" });
  });
  await page.waitForTimeout(300);
  const pageCount = () => page.evaluate(() => Object.keys(window.__vooEditors || {}).length);
  const before = await pageCount();
  const nodeId = pageIds.target;
  if (!nodeId) throw new Error("No editor instance");
  const requestDelete = () => page.evaluate((id) => {
    window.dispatchEvent(new CustomEvent("editor:request-delete-canvas", { detail: { nodeId: id } }));
  }, nodeId);

  const renameCheck = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const id = useDesignStore.getState().editingNodeId;
    const original = useDesignStore.getState().nodes.find((node) => node.id === id)?.data?.label;
    useDesignStore.getState().renameEditorPage(id, "Renamed");
    const renamed = useDesignStore.getState().nodes.find((node) => node.id === id)?.data?.label;
    useDesignStore.getState().undo();
    const restored = useDesignStore.getState().nodes.find((node) => node.id === id)?.data?.label;
    return { original, renamed, restored };
  });
  console.log("RENAME", JSON.stringify(renameCheck));
  if (renameCheck.renamed !== "Renamed" || renameCheck.restored !== renameCheck.original) {
    throw new Error(`Rename undo failed: ${JSON.stringify(renameCheck)}`);
  }

  const reorderCheck = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const state = useDesignStore.getState();
    const id = state.editingNodeId;
    const ids = state.nodes.map((node) => node.id);
    const index = ids.indexOf(id);
    const direction = index > 0 ? -1 : 1;
    useDesignStore.getState().reorderEditorPage(id, direction);
    const after = useDesignStore.getState().nodes.map((node) => node.id);
    useDesignStore.getState().undo();
    const restored = useDesignStore.getState().nodes.map((node) => node.id);
    return { id, index, direction, moved: after.indexOf(id) === index + direction, restoredSame: restored.join() === ids.join() };
  });
  console.log("REORDER", JSON.stringify(reorderCheck));
  if (!reorderCheck.moved || !reorderCheck.restoredSame) throw new Error(`Reorder undo failed: ${JSON.stringify(reorderCheck)}`);

  await requestDelete();
  await page.waitForTimeout(300);
  const dialog = page.getByTestId("confirm-delete-canvas");
  if (!(await dialog.isVisible())) throw new Error("Delete-canvas confirm did not open");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  if (await dialog.count()) throw new Error("Escape did not close the confirm");
  if ((await pageCount()) !== before) throw new Error("Escape deleted the page");

  await requestDelete();
  await page.waitForTimeout(300);
  await page.getByTestId("confirm-delete-canvas-confirm").click();
  await page.waitForTimeout(600);
  const stillThere = await page.evaluate(async (id) => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    return useDesignStore.getState().nodes.some((node) => node.id === id);
  }, nodeId);
  console.log(JSON.stringify({ before, after: await pageCount(), deletedNodeStillPresent: stillThere }));
  if (stillThere) throw new Error("Confirm did not delete the page node");
  const afterUndo = await page.evaluate(async (id) => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.getState().undo();
    const state = useDesignStore.getState();
    return { present: state.nodes.some((node) => node.id === id), active: state.editingNodeId };
  }, nodeId);
  console.log("UNDO_DELETE", JSON.stringify(afterUndo));
  if (!afterUndo.present) throw new Error("Undo did not restore the deleted page");
  console.log("page delete confirm e2e passed");

});

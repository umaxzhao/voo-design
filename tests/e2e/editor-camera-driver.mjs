import assert from "node:assert/strict";

/**
 * Shared camera setup for canvas drag tests.
 *
 * A drag that starts while the page is still at its fit camera can land on the
 * free-stage marquee plane instead of the page engine. Tests that mean to drag
 * artwork set the camera they expect first, and every drag start re-checks it.
 */
export const DRAG_CAMERA = Object.freeze({ zoom: 1, panX: 220, panY: 200 });

export async function setSharedCamera(page, camera = DRAG_CAMERA) {
  await page.evaluate(async (next) => {
    const store = window.__vooStore;
    if (typeof store?.setEditorCamera === "function") {
      store.setEditorCamera(next);
    } else {
      const { useDesignStore } = await import("/src/store/design_store.js");
      useDesignStore.setState({ editorCamera: { ...next }, pendingArtboardFitId: null });
    }
  }, camera);
  await page.waitForFunction(({ zoom, panX, panY }) => {
    const layer = document.querySelector('[data-testid="editor-artboards-layer"]');
    if (!layer) return false;
    const matrix = new DOMMatrixReadOnly(getComputedStyle(layer).transform);
    const liveZoom = window.__vooEditor?.getViewport?.()?.zoom ?? zoom;
    return Math.abs(matrix.m41 - panX) < 0.5 &&
      Math.abs(matrix.m42 - panY) < 0.5 &&
      Math.abs(liveZoom - zoom) < 1e-6;
  }, camera, { timeout: 10000 });
}

export async function assertSharedCamera(page, camera = DRAG_CAMERA) {
  const live = await page.evaluate(() => {
    const layer = document.querySelector('[data-testid="editor-artboards-layer"]');
    const matrix = layer ? new DOMMatrixReadOnly(getComputedStyle(layer).transform) : null;
    return {
      panX: matrix?.m41 ?? null,
      panY: matrix?.m42 ?? null,
      zoom: window.__vooEditor?.getViewport?.()?.zoom ?? null,
    };
  });
  assert.ok(
    live.panX !== null &&
      Math.abs(live.panX - camera.panX) < 0.5 &&
      Math.abs(live.panY - camera.panY) < 0.5 &&
      Math.abs(live.zoom - camera.zoom) < 1e-6,
    `drag-before-camera: expected ${JSON.stringify(camera)}, got ${JSON.stringify(live)}`,
  );
}

/** Press on artwork only after the shared camera matches the test's setup. */
export async function beginCanvasDrag(page, point, camera = DRAG_CAMERA) {
  await assertSharedCamera(page, camera);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
}

/**
 * The Alt-drag Group contract, shared by the local e2e and the online smoke:
 * duplicate the Group and its child, select the copy, and undo once.
 */
export async function runAltGroupCopyScenario(page, camera = DRAG_CAMERA) {
  await page.evaluate(() => {
    const editor = window.__vooEditor;
    editor.setDoc({ ...editor.getDocument(), isCanvasRoot: true, width: 1000, height: 600, nodes: [
      { id: "source-frame", kind: "group", isFrame: true, frame: true, visible: true, x: 40, y: 40, width: 240, height: 180, fill: "#ffffff" },
      { id: "source-group", kind: "group", parentId: "source-frame", visible: true, x: 70, y: 70, width: 110, height: 80 },
      { id: "source-child", kind: "rect", parentId: "source-group", visible: true, x: 80, y: 80, width: 70, height: 50, fill: "#00ff00" },
      { id: "sibling", kind: "group", isFrame: true, visible: true, x: 700, y: 40, width: 180, height: 180, fill: "#0000ff" },
    ] });
    editor.setTool("select");
    editor.selectGroup("source-group");
    if (editor.getSnappingEnabled()) editor.toggleSnapping();
  });
  await setSharedCamera(page, camera);
  const point = await page.evaluate(() => {
    const board = document.querySelector("[data-editor-artboard]").getBoundingClientRect();
    const viewport = window.__vooEditor.getViewport();
    return { x: board.left + 110 * viewport.zoom + (viewport.panX || 0), y: board.top + 105 * viewport.zoom + (viewport.panY || 0) };
  });
  await page.keyboard.down("Alt");
  await beginCanvasDrag(page, point, camera);
  await page.mouse.move(point.x + 40, point.y + 20, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await page.waitForTimeout(300);
  const result = await page.evaluate(() => {
    const editor = window.__vooEditor;
    const copies = editor.getDocument().nodes
      .filter((node) => !node.id.startsWith("source-") && node.id !== "sibling");
    return {
      copies: copies.map((node) => ({ id: node.id, parentId: node.parentId })),
      selected: editor.getSelectedIds(),
      group: editor.getSelectedGroup()?.id ?? null,
    };
  });
  assert.equal(result.copies.length, 2, `Alt-drag must duplicate the Group and child: ${JSON.stringify(result)}`);
  const copyGroup = result.copies.find((node) => !result.copies.some((other) => other.id === node.parentId));
  assert.ok(copyGroup, "the copy has a root Group");
  assert.equal(result.copies.filter((node) => node.parentId === copyGroup.id).length, 1, "the copy keeps its child");
  assert.equal(result.group, copyGroup.id, "the copied Group is the selected unit");
  assert.ok(result.selected.length > 0 &&
    result.selected.every((id) => result.copies.some((node) => node.id === id)), "selection belongs to the copy");
  await page.evaluate(() => window.__vooEditor.undo());
  const undone = await page.evaluate(() => {
    const editor = window.__vooEditor;
    return {
      copies: editor.getDocument().nodes.filter((node) => !node.id.startsWith("source-") && node.id !== "sibling").length,
      group: editor.getSelectedGroup()?.id ?? null,
    };
  });
  assert.equal(undone.copies, 0, "one undo removes the duplicate");
  assert.equal(undone.group, "source-group", "one undo restores the source selection");
  return { copies: result.copies.length, group: result.group, undone };
}

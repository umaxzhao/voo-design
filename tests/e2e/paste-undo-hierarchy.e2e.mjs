import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");
    const ids = [];
    for (let i = 0; i < 3; i += 1) {
      const node = e.addRectAt({ x: 100 + i * 70, y: 120 });
      e.updateNode(node.id, { width: 40, height: 40, fill: `hsl(${i * 70}, 70%, 50%)` });
      ids.push(node.id);
    }
    const doc = () => e.getDocument();
    const snapshot = () => doc().nodes.map((n) => ({ id: n.id, parentId: n.parentId ?? null, x: Math.round(n.x), y: Math.round(n.y) }));
    const before = snapshot();

    // Multi-layer paste is one undoable step.
    e.selectExactly(ids);
    e.copy();
    e.paste();
    const afterPaste = snapshot();
    const added = afterPaste.filter((n) => !before.some((b) => b.id === n.id));
    await e.undo();
    const afterUndo = snapshot();
    await e.redo();
    const afterRedo = snapshot();

    // Group + children pasted into another page keep the hierarchy and offset.
    const groupId = (() => { e.selectExactly(ids.slice(0, 2)); return e.groupSelection(); })();
    e.selectExactly([groupId]);
    e.copy();
    const sourceGroup = e.getNode(groupId);
    const sourceChildren = doc().nodes.filter((n) => n.parentId === groupId).sort((a, b) => a.x - b.x);
    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.getState().newVooProject({ label: "Paste Target" });
    await new Promise((resolve) => {
      const started = performance.now();
      const timer = setInterval(() => {
        if (window.__vooEditor && window.__vooEditor !== e && performance.now() - started > 200) { clearInterval(timer); resolve(); }
        if (performance.now() - started > 15000) { clearInterval(timer); resolve(); }
      }, 100);
    });
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (document.querySelector('[data-testid="design-editor"] [data-open-guard]')?.getAttribute("data-open-guard") === "off") break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const second = window.__vooEditor;
    second.setDoc({ ...second.getDocument(), isCanvasRoot: true, nodes: [] });
    const beforeIds = second.getDocument().nodes.map((n) => n.id);
    second.paste();
    const pastedNodes = second.getDocument().nodes;
    const pastedGroup = pastedNodes.find((n) => !beforeIds.includes(n.id) && n.kind === "group");
    const pastedChildren = pastedNodes.filter((n) => pastedGroup && n.parentId === pastedGroup.id).sort((a, b) => a.x - b.x);
    const childOffsets = pastedChildren.map((n, i) => ({ x: n.x - sourceChildren[i].x, y: n.y - sourceChildren[i].y }));
    const hierarchy = {
      groupPasted: Boolean(pastedGroup),
      childCount: pastedChildren.length,
      groupAtRoot: pastedGroup ? (pastedGroup.parentId ?? null) === null : null,
      allChildrenUnderGroup: pastedChildren.length === sourceChildren.length && pastedChildren.every((n) => n.parentId === pastedGroup.id),
      groupOffset: pastedGroup ? { x: pastedGroup.x - sourceGroup.x, y: pastedGroup.y - sourceGroup.y } : null,
      childOffsets,
      childrenKeptIds: pastedChildren.every((n) => !sourceChildren.some((s) => s.id === n.id)),
    };
    await second.undo();
    const hierarchyUndo = second.getDocument().nodes.some((n) => n.id === pastedGroup?.id);

    return {
      addedCount: added.length,
      addedIdsUnique: added.every((n) => !ids.includes(n.id)),
      oneUndo: JSON.stringify(afterUndo) === JSON.stringify(before),
      redoRestored: JSON.stringify(afterRedo) === JSON.stringify(afterPaste),
      hierarchy,
      hierarchyUndo,
    };
  });
  console.log(JSON.stringify(result));
  assert.equal(result.addedCount, 3, "one paste adds three layers");
  assert.equal(result.addedIdsUnique, true);
  assert.equal(result.oneUndo, true, "one undo removes the whole paste");
  assert.equal(result.redoRestored, true, "redo restores the whole paste");
  assert.equal(result.hierarchy.groupPasted, true);
  assert.equal(result.hierarchy.childCount, 2, "pasted group keeps both children");
  assert.equal(result.hierarchy.groupAtRoot, true);
  assert.equal(result.hierarchy.allChildrenUnderGroup, true, "pasted children stay under the pasted group");
  for (const offset of result.hierarchy.childOffsets) {
    assert.deepEqual(offset, result.hierarchy.groupOffset, "group and children share the paste offset");
  }
  assert.ok(result.hierarchy.groupOffset.x > 0 && result.hierarchy.groupOffset.y > 0, "paste offsets the group");
  assert.equal(result.hierarchy.childrenKeptIds, true, "pasted children get new ids");
  assert.equal(result.hierarchyUndo, false, "one undo removes the pasted group");
});

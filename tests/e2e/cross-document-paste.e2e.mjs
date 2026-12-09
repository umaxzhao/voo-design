import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { useDesignStore } = await import("/src/store/design_store.js");
    const { createRectNode } = await import("/src/canvas/editor/scene_model.js");
    const first = window.__vooEditor;
    first.setDoc({ ...first.getDocument(), isCanvasRoot: true, nodes: [
      { ...createRectNode({ x: 60, y: 70, width: 90, height: 50, fill: "#ff0000" }), id: "from-a", name: "From A" },
    ] });
    first.selectExactly(["from-a"]);
    await first.copySelected();
    first.setDoc({ ...first.getDocument(), nodes: [] });
    useDesignStore.getState().newVooProject({ label: "Paste Target" });
    await new Promise((resolve) => {
      const started = performance.now();
      const timer = setInterval(() => {
        if (window.__vooEditor && window.__vooEditor !== first && performance.now() - started > 200) { clearInterval(timer); resolve(); }
        if (performance.now() - started > 15000) { clearInterval(timer); resolve(); }
      }, 100);
    });
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (document.querySelector('[data-testid="design-editor"] [data-open-guard]')?.getAttribute("data-open-guard") === "off") break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const second = window.__vooEditor;
    second.setDoc({ ...second.getDocument(), isCanvasRoot: true, nodes: [
      { ...createRectNode({ x: 400, y: 300, width: 50, height: 50, fill: "#00ff00" }), id: "existing-b", name: "Existing B" },
    ] });
    const beforeIds = second.getDocument().nodes.map((node) => node.id);
    const pasted = second.paste();
    const nodes = second.getDocument().nodes;
    const added = nodes.filter((node) => !beforeIds.includes(node.id));
    const copy = added[0];
    const outcome = {
      pasted, added: added.map((node) => ({ id: node.id, name: node.name, fill: node.fill, x: node.x, y: node.y })),
      uniqueId: Boolean(copy) && !beforeIds.includes(copy.id) && copy.id !== "from-a",
      styleKept: copy?.fill === "#ff0000" && copy?.width === 90 && copy?.height === 50,
      offset: copy ? { x: copy.x - 60, y: copy.y - 70 } : null,
    };
    await new Promise((resolve) => setTimeout(resolve, 250));
    await second.undo();
    outcome.afterUndo = second.getDocument().nodes.map((node) => node.id);
    outcome.oneUndo = JSON.stringify(outcome.afterUndo) === JSON.stringify(beforeIds);
    await second.redo();
    outcome.afterRedo = second.getDocument().nodes.map((node) => node.id);
    outcome.redoRestored = outcome.afterRedo.includes(copy?.id ?? "");

    // Two consecutive pastes must unwind two history entries, in order.
    second.paste();
    second.paste();
    await new Promise((resolve) => setTimeout(resolve, 250));
    outcome.afterTwoPastes = second.getDocument().nodes.length;
    await second.undo();
    await second.undo();
    outcome.afterTwoUndo = second.getDocument().nodes.map((node) => node.id);
    outcome.twoUndoDepth = JSON.stringify(outcome.afterTwoUndo) === JSON.stringify(outcome.afterRedo);
    await second.redo();
    await second.redo();
    outcome.afterTwoRedo = second.getDocument().nodes.length;
    return outcome;
  });
  assert.equal(result.uniqueId, true, `id not unique: ${JSON.stringify(result)}`);
  assert.equal(result.styleKept, true, `style lost: ${JSON.stringify(result)}`);
  assert.equal(result.oneUndo, true, `undo not one-step: ${JSON.stringify(result)}`);
  assert.equal(result.twoUndoDepth, true, `two pastes need two undos: ${JSON.stringify(result)}`);
  assert.equal(result.afterTwoRedo, result.afterTwoPastes, "redo restores both pastes");
  console.log(JSON.stringify({ passed: ["cross-document paste", "unique id", "style", "one undo"], ...result }));
});

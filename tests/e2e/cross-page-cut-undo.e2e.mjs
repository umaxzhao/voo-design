import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = window.__vooEditor;
    e.setTool("select");
    const ids = [];
    for (let i = 0; i < 3; i += 1) {
      const node = e.addRectAt({ x: 100 + i * 60, y: 100 });
      e.updateNode(node.id, { width: 40, height: 40, fill: `#00000${i}`, name: `Source-${i}` });
      ids.push(node.id);
    }
    const orderA = () => e.getDocument().nodes.map((n) => n.id);
    const sourceBefore = orderA();
    e.selectExactly([ids[1]]);
    await e.cut();
    const sourceCut = orderA();
    await e.undo();
    const sourceUndo = orderA();
    await e.redo();
    const sourceRedo = orderA();

    const { useDesignStore } = await import("/src/store/design_store.js");
    useDesignStore.getState().newVooProject({ label: "Target Page" });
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
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const second = window.__vooEditor;
    for (let i = 0; i < 2; i += 1) {
      const node = second.addRectAt({ x: 300 + i * 50, y: 200 });
      second.updateNode(node.id, { width: 30, height: 30, name: `Target-${i}` });
    }
    const orderB = () => second.getDocument().nodes.map((n) => n.id);
    const targetBefore = orderB();
    second.selectExactly([]);
    second.paste();
    const targetAfter = orderB();
    const pasted = targetAfter.filter((id) => !targetBefore.includes(id));
    const pastedNode = second.getNode(pasted[0]);
    await second.undo();
    const targetUndo = orderB();
    await second.redo();
    const targetRedo = orderB();
    return {
      sourceBefore, sourceCut, sourceUndo, sourceRedo,
      targetBefore, targetAfter, targetUndo, targetRedo,
      pastedCount: pasted.length,
      pastedAt: targetAfter.indexOf(pasted[0]),
      pastedParent: pastedNode?.parentId ?? null,
      pastedName: pastedNode?.name,
    };
  });
  console.log(JSON.stringify(result));
  assert.deepEqual(result.sourceCut, result.sourceBefore.filter((id) => id !== result.sourceBefore[1]));
  assert.deepEqual(result.sourceUndo, result.sourceBefore, "cut is one undoable step");
  assert.deepEqual(result.sourceRedo, result.sourceCut);
  assert.equal(result.pastedCount, 1);
  assert.equal(result.pastedParent, null, "pasted layer lands at the target root");
  assert.equal(result.pastedName, "Source-1");
  assert.equal(result.pastedAt, result.targetAfter.length - 1, "pasted layer is on top");
  assert.deepEqual(result.targetUndo, result.targetBefore, "paste undo restores the target order");
  assert.deepEqual(result.targetRedo, result.targetAfter, "paste redo restores the target order");
});

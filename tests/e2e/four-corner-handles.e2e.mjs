/**
 * Selection chrome on every object type must expose exactly four corner
 * handles: no edge midpoints and no separate rotation stem.
 */
import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page, errors }) => {
  const result = await page.evaluate(() => {
    const engine = window.__vooEditor;
    const base = { x: 100, y: 100, width: 400, height: 250, visible: true, opacity: 1, locked: false, fill: "#ff0000" };
    const nodes = [
      { ...base, id: "rect", kind: "rect" },
      { ...base, id: "ellipse", kind: "ellipse" },
      { ...base, id: "text", kind: "text", text: "中文标题", fontSize: 24, fontFamily: "sans-serif" },
      { ...base, id: "path", kind: "path", pen: true, points: [{ x: 0, y: 0 }, { x: 200, y: 100 }] },
      { ...base, id: "frame", kind: "group", isFrame: true },
      { ...base, id: "model", kind: "model3d", model: {} },
      { ...base, id: "video", kind: "video", media: {} },
    ];
    engine.setDoc({ ...engine.getDocument(), isCanvasRoot: true, nodes });
    const art = document.querySelector("[data-editor-artboard]").getBoundingClientRect();
    const doc = engine.getDocument();
    const hit = (x, y) =>
      engine.hasHandleUnder({
        clientX: art.left + (x / doc.width) * art.width,
        clientY: art.top + (y / doc.height) * art.height,
      });
    const report = {};
    for (const node of nodes) {
      engine.selectExactly([node.id]);
      const live = engine.getNode(node.id);
      const { x, y, width, height } = live;
      report[node.id] = {
        corners: [hit(x, y), hit(x + width, y), hit(x + width, y + height), hit(x, y + height)],
        edges: [
          hit(x + width / 2, y),
          hit(x + width, y + height / 2),
          hit(x + width / 2, y + height),
          hit(x, y + height / 2),
        ],
      };
    }
    engine.selectExactly(["rect", "ellipse"]);
    const selected = engine.getSelectedNodes();
    const left = Math.min(...selected.map((node) => node.x));
    const top = Math.min(...selected.map((node) => node.y));
    const right = Math.max(...selected.map((node) => node.x + node.width));
    const bottom = Math.max(...selected.map((node) => node.y + node.height));
    const multi = {
      corners: [hit(left, top), hit(right, top), hit(right, bottom), hit(left, bottom)],
      edges: [hit((left + right) / 2, top), hit(right, (top + bottom) / 2), hit((left + right) / 2, bottom), hit(left, (top + bottom) / 2)],
    };
    return { report, multi };
  });
  for (const [kind, handles] of Object.entries(result.report)) {
    assert.equal(handles.corners.filter(Boolean).length, 4, `${kind}: four corners ${JSON.stringify(handles)}`);
    assert.equal(handles.edges.filter(Boolean).length, 0, `${kind}: no edge handles ${JSON.stringify(handles)}`);
  }
  assert.equal(result.multi.corners.filter(Boolean).length, 4, "multi-selection keeps four corners");
  assert.equal(result.multi.edges.filter(Boolean).length, 0, "multi-selection has no edge handles");
  assert.deepEqual(errors, []);
  console.log("PASS four corner handles only on every object type and multi-selection");
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { CANVAS_TOOL_SCHEMAS, executeCanvasTool } from "../../src/canvas/agent/canvas_tools.js";
import { createDrawingShapesApi } from "../../src/canvas/editor/drawing_api_shapes.js";
import { createHistory } from "../../src/canvas/editor/editor_history.js";
import { measureText } from "../../src/canvas/editor/text_metrics.js";
import { documentToSvg } from "../../src/canvas/editor/editor_svg.js";
import { reflowAutoLayout } from "../../src/canvas/editor/auto-layout-reflow.js";

const node = (type = "rect", extra = {}) => ({ type, name: type, x: 100, y: 200, width: 240, height: 80, ...extra });
const plan = (count, extra = {}) => Array.from({ length: count }, (_, index) => node("rect", { name: `Node ${index}`, x: index, y: index, width: 10, height: 10, ...extra }));

describe("build_layout", () => {
  let doc, editor, history, measured, selectedIds;
  beforeEach(() => {
    globalThis.window ??= new EventTarget();
    doc = { nodes: [] };
    selectedIds = [];
    history = createHistory();
    history.reset({ doc: JSON.stringify(doc) });
    const ctx = { save() {}, restore() {}, measureText: vi.fn(text => ({ width: text.length * 8 })) };
    measured = vi.fn(n => measureText(ctx, n));
    // Mirror the editor's setDoc measurement boundary, using real drawing helpers,
    // text metrics and history. No browser is needed.
    const setDoc = (next, { commit = true } = {}) => {
      doc = { ...next, nodes: next.nodes.map(n => n.kind === "text" ? { ...n, ...measured(n) } : n) };
      if (commit) history.push({ doc: JSON.stringify(doc) });
    };
    editor = {
      ...createDrawingShapesApi({ getDoc: () => doc, setDoc, selectMany: vi.fn() }),
      getDoc: () => doc,
      setDoc,
      getNode: id => doc.nodes.find(n => n.id === id),
      updateNode: vi.fn((id, patch) => setDoc({ ...doc, nodes: doc.nodes.map(n => n.id === id ? { ...n, ...patch } : n) })),
      getSelectedIds: vi.fn(() => selectedIds.slice()),
      getSelection: vi.fn(() => (selectedIds.length ? { kind: "layers", ids: selectedIds.slice() } : { kind: null })),
      getSelectedGroup: vi.fn(() => null),
      getIsolationGroupId: vi.fn(() => null),
      getTool: vi.fn(() => "select"),
      setTool: vi.fn(),
      selectExactly: vi.fn(ids => { selectedIds = [...ids]; }),
      select: vi.fn(id => { selectedIds = [id]; }),
      selectGroup: vi.fn(),
      selectBackground: vi.fn(),
      requestRender: vi.fn(),
      beginBatch: vi.fn(() => history.beginBatch()),
      endBatch: vi.fn(() => history.endBatch()),
      // The current editor keeps this optional legacy alias, but it does not
      // own a real commit. Public document replacement must close the batch.
      commitEditorDocument: vi.fn(),
    };
    window.__vooEditor = editor;
  });

  it("registers its recursive schema and documents absolute coordinates", () => {
    const schema = CANVAS_TOOL_SCHEMAS.find(s => s.function.name === "build_layout").function;
    expect(schema.description).toContain("absolute canvas coordinates");
    expect(schema.description).toContain("one top-level frame");
    expect(schema.description).toContain("type=text for editable copy");
    expect(schema.description).toContain("path requires SVG d data");
    expect(schema.description).toContain("capture_canvas and inspect_layout");
    expect(schema.description).toContain("Text defaults to auto sizing from its content");
    expect(schema.parameters.$defs.node.properties.textSizing.enum).toEqual(["auto", "fixed"]);
    expect(schema.parameters.$defs.node.properties.children.items.$ref).toBe("#/$defs/node");
  });

  it("creates nested frames and all shape types with ownership and styles", async () => {
    const result = await executeCanvasTool("build_layout", { nodes: [node("frame", { autoLayout: { layout: "vertical", gap: 12, padding: 16 }, children: [
      node("frame", { name: "Inner", children: [node("text", { text: "Hello", fontSize: 24, color: "#123456" })] }),
      node("ellipse", { fill: "#eee", opacity: 0.5 }), node("line", { width: 50, height: 0, stroke: "#333", strokeWidth: 2 }),
      node("path", { name: "Vector leaf", d: "M 0 0 L 30 10 C 20 30 10 30 0 0 Z", x: 120, y: 220, fill: "#2b7a55" }),
    ] })] });
    expect(result.count).toBe(6);
    expect(result.created.map(n => n.type)).toEqual(["frame", "frame", "text", "ellipse", "line", "path"]);
    const [outer, inner, text, ellipse, line, path] = doc.nodes;
    expect(outer).toMatchObject({ isFrame: true, autoLayout: { direction: "vertical", gap: 12, padding: { top: 16, right: 16, bottom: 16, left: 16 } } });
    expect(inner).toMatchObject({ parentId: outer.id, x: 100, y: 200 });
    expect(text).toMatchObject({ parentId: inner.id, text: "Hello", fill: "#123456", fontSize: 24 });
    expect(ellipse).toMatchObject({ parentId: outer.id, kind: "ellipse", opacity: 0.5 });
    expect(line).toMatchObject({ parentId: outer.id, kind: "path", stroke: "#333", strokeWidth: 2 });
    expect(path).toMatchObject({ parentId: outer.id, kind: "path", name: "Vector leaf", fill: "#2b7a55" });
    expect(path.points.length).toBeGreaterThanOrEqual(3);
    expect(path.d).toBeUndefined();
    expect(documentToSvg({ isCanvasRoot: true, width: 1440, height: 900, nodes: doc.nodes })).toContain("<path");
    const pathId = path.id;
    const originalX = path.points[0].x;
    await executeCanvasTool("edit_path_nodes", { layerId: pathId, ops: [{ op: "move", index: 0, dx: 5, dy: 3 }] });
    expect(doc.nodes.find(item => item.id === pathId).points[0].x).toBe(originalX + 5);
    expect(JSON.parse(history.undo().doc).nodes.find(item => item.id === pathId).points[0].x).toBe(originalX);
    expect(JSON.parse(history.redo().doc).nodes.find(item => item.id === pathId).points[0].x).toBe(originalX + 5);
  });

  it("builds UI auto-layout frames with wrap, per-side padding and child sizing modes", async () => {
    await executeCanvasTool("build_layout", { nodes: [node("frame", {
      width: 360,
      height: 240,
      autoLayout: {
        direction: "horizontal", wrap: true, gap: 12, crossGap: 20,
        padding: { top: 8, right: 16, bottom: 24, left: 32 },
        alignItems: "center", justifyContent: "space-evenly", alignContent: "end",
        widthMode: "fixed", heightMode: "fixed", minWidth: 300, maxWidth: 420,
      },
      children: [
        node("rect", { name: "Flexible card", width: 120, height: 60, layoutWidth: "fill", layoutHeight: "hug" }),
        node("text", { name: "Absolute label", text: "Pinned", layoutPosition: "absolute" }),
      ],
    })] });

    const [frame, flexible, absolute] = doc.nodes;
    expect(frame.autoLayout).toMatchObject({
      direction: "horizontal", wrap: true, gap: 12, crossGap: 20,
      padding: { top: 8, right: 16, bottom: 24, left: 32 },
      alignItems: "center", justifyContent: "space-evenly", alignContent: "end",
      widthMode: "fixed", heightMode: "fixed", minWidth: 300, maxWidth: 420,
    });
    expect(flexible).toMatchObject({ layoutWidth: "fill", layoutHeight: "hug", parentId: frame.id });
    expect(absolute).toMatchObject({ layoutPosition: "absolute", parentId: frame.id });
    const resolved = reflowAutoLayout(doc);
    expect(resolved.nodes.find(item => item.id === flexible.id).width).toBeGreaterThan(0);
    expect(resolved.nodes.find(item => item.id === absolute.id).x).toBe(absolute.x);
  });

  it("auto-sizes generated text to its content width", async () => {
    await executeCanvasTool("build_layout", { nodes: [node("text", { text: "Hairline 01", fontSize: 16, width: 240, height: 80 })] });
    expect(measured).toHaveBeenCalledWith(expect.objectContaining({ text: "Hairline 01", boxWidth: 0 }));
    expect(doc.nodes[0].width).toBeGreaterThan(0);
    expect(doc.nodes[0].width).toBeLessThan(240);
    expect(doc.nodes[0].boxWidth).toBe(0);
    expect(doc.nodes[0]).not.toHaveProperty("textSizing");
  });

  it("wraps generated text only when fixed sizing is explicit", async () => {
    await executeCanvasTool("build_layout", { nodes: [node("text", { text: "Hello\nWorld", textSizing: "fixed", fontSize: 30, fontFamily: "Inter", fontWeight: 700, lineHeight: 1.5, letterSpacing: 2, width: 200, height: 1 })] });
    expect(measured).toHaveBeenCalledWith(expect.objectContaining({ text: "Hello\nWorld", fontSize: 30, fontWeight: 700, fontFamily: "Inter", boxWidth: 200, lineHeight: 1.5, letterSpacing: 2 }));
    expect(doc.nodes[0]).toMatchObject({ width: 200, height: 90, boxWidth: 200 });
  });

  it("adds to an existing parent using absolute coordinates", async () => {
    const parent = await executeCanvasTool("create_frame", node("frame"));
    await executeCanvasTool("build_layout", { parentId: parent.layerId, nodes: [node("rect", { x: 12, y: 24 })] });
    expect(doc.nodes[1]).toMatchObject({ parentId: parent.layerId, x: 12, y: 24 });
  });

  it.each([
    [{ nodes: [] }, /nodes must be a non-empty array/],
    [{ nodes: [node("star")] }, /nodes\[0\].type/],
    [{ nodes: [node("rect", { width: -1 })] }, /width must be non-negative/],
    [{ nodes: [node("rect", { x: NaN })] }, /x must be a finite number/],
    [{ nodes: [node("rect", { children: [node()] })] }, /children requires a frame/],
    [{ nodes: [node("frame", { children: [node("path")] })] }, /d is required for path nodes/],
    [{ nodes: [node("frame", { children: [node("path", { d: "not a path" })] })] }, /\.d is (invalid|must describe at least two path points)/],
    [{ nodes: [node("rect", { d: "M 0 0 L 1 1" })] }, /d is only supported for path nodes/],
    [{ nodes: [node("frame", { autoLayout: { layout: "diagonal" } })] }, /autoLayout.layout/],
    [{ nodes: [node("frame", { autoLayout: { wrap: "yes" } })] }, /autoLayout.wrap/],
    [{ nodes: [node("frame", { children: [node("rect", { layoutWidth: "stretch" })] })] }, /layoutWidth/],
    [{ nodes: [node("text", { fontSize: 0 })] }, /fontSize must be positive/],
    [{ nodes: [node("rect", { textSizing: "fixed" })] }, /textSizing requires a text node/],
    [{ nodes: [node("text", { textSizing: "shrink" })] }, /textSizing must be auto or fixed/],
    [{ nodes: [node("rect", { opacity: 2 })] }, /opacity/],
    [{ nodes: [node("rect", { shadow: { blur: "bad" } })] }, /shadow.blur/],
    [{ parentId: "missing", nodes: [node()] }, /parentId.*not found/],
    [{ nodes: [node("frame", { children: Array.from({ length: 200 }, () => node()) })] }, /at most 200/],
    [{ nodes: [node(), node("text", { text: 12 })] }, /text must be a string/],
  ])("rejects invalid input before any writes: %j", async (args, message) => {
    await expect(executeCanvasTool("build_layout", args)).rejects.toThrow(message);
    expect(doc.nodes).toHaveLength(0);
    expect(editor.beginBatch).not.toHaveBeenCalled();
  });

  it("creates exactly one undo entry and restores the whole tree with redo", async () => {
    await executeCanvasTool("build_layout", { nodes: [node("frame", { children: [node(), node("text", { text: "Done" })] })] });
    expect(editor.beginBatch).toHaveBeenCalledOnce();
    expect(editor.endBatch).toHaveBeenCalledOnce();
    expect(editor.commitEditorDocument).not.toHaveBeenCalled();
    expect(JSON.parse(history.undo().doc).nodes).toEqual([]);
    expect(history.undo()).toBeNull();
    expect(JSON.parse(history.redo().doc).nodes).toHaveLength(3);
  });

  it("batches older hosts through mute", async () => {
    delete editor.beginBatch;
    delete editor.endBatch;
    delete editor.setDoc;
    editor.commitEditorDocument.mockImplementation(() => history.push({ doc: JSON.stringify(doc) }));
    editor.mute = vi.fn(fn => history.mute(fn));
    await executeCanvasTool("build_layout", { nodes: [node(), node("text", { text: "Done" })] });
    expect(editor.mute).toHaveBeenCalledOnce();
    expect(JSON.parse(history.undo().doc).nodes).toEqual([]);
    expect(history.undo()).toBeNull();
  });

  it("nests inside an agent history batch without committing it prematurely", async () => {
    history.beginBatch();
    await executeCanvasTool("build_layout", { nodes: [node()] });
    expect(history.undo()).toBeNull();
    history.endBatch();
    editor.setDoc(editor.getDoc());
    expect(JSON.parse(history.undo().doc).nodes).toEqual([]);
  });

  it.each(["first-patch", "second-child"])("rolls back a runtime failure at %s without adding history", async failure => {
    const before = JSON.stringify(doc), beforeIndex = history.getCurrentIndex();
    const key = failure === "first-patch" ? "updateNode" : "addRectAt";
    const original = editor[key]; let calls = 0;
    editor[key] = (...args) => {
      if (++calls === (failure === "first-patch" ? 1 : 2)) throw new Error("injected-build-layout-failure");
      return original(...args);
    };
    try {
      await expect(executeCanvasTool("build_layout", { nodes: [node("frame", { children: [node(), node()] })] }))
        .rejects.toThrow("injected-build-layout-failure");
    } finally { editor[key] = original; }
    expect(JSON.stringify(doc)).toBe(before);
    expect(history.getCurrentIndex()).toBe(beforeIndex);
    expect(editor.endBatch).toHaveBeenCalledOnce();
    expect(history.isMuted()).toBe(false);
    await executeCanvasTool("build_layout", { nodes: [node()] });
    expect(history.getCurrentIndex()).toBe(beforeIndex + 1);
    expect(JSON.parse(history.undo().doc).nodes).toEqual([]);
  });

  it("builds a synthetic 100-node plan as one bounded history entry with unique receipts", async () => {
    const started = performance.now();
    const result = await executeCanvasTool("build_layout", { nodes: plan(100) });
    const elapsed = performance.now() - started;
    expect(result.count).toBe(100);
    expect(new Set(result.created.map(item => item.id)).size).toBe(100);
    expect(doc.nodes).toHaveLength(100);
    expect(editor.beginBatch).toHaveBeenCalledOnce();
    expect(editor.endBatch).toHaveBeenCalledOnce();
    expect(history.getCurrentIndex()).toBe(1);
    expect(JSON.parse(history.undo().doc).nodes).toEqual([]);
    expect(history.undo()).toBeNull();
    expect(JSON.parse(history.redo().doc).nodes).toHaveLength(100);
    expect(elapsed).toBeLessThan(5000);
  });

  it("rejects a synthetic 500-node plan before any write or history batch", async () => {
    await expect(executeCanvasTool("build_layout", { nodes: plan(500) })).rejects.toThrow(/at most 200/);
    expect(doc.nodes).toHaveLength(0);
    expect(editor.beginBatch).not.toHaveBeenCalled();
    expect(history.getCurrentIndex()).toBe(0);
  });

  it("rolls back a 100-node plan when an operation fails midway", async () => {
    const before = JSON.stringify(doc), beforeIndex = history.getCurrentIndex();
    const original = editor.updateNode; let calls = 0;
    editor.updateNode = (...args) => {
      if (++calls === 50) throw new Error("injected-midway-failure");
      return original(...args);
    };
    try {
      await expect(executeCanvasTool("build_layout", { nodes: plan(100) })).rejects.toThrow("injected-midway-failure");
    } finally { editor.updateNode = original; }
    expect(JSON.stringify(doc)).toBe(before);
    expect(history.getCurrentIndex()).toBe(beforeIndex);
    expect(history.isMuted()).toBe(false);
    await executeCanvasTool("build_layout", { nodes: [node()] });
    expect(history.getCurrentIndex()).toBe(beforeIndex + 1);
  });

  it("refuses a locked parent before creating a batch", async () => {
    const parent = await executeCanvasTool("create_frame", node("frame"));
    doc = { ...doc, nodes: doc.nodes.map(item => item.id === parent.layerId ? { ...item, locked: true } : item) };
    const before = JSON.stringify(doc), beforeIndex = history.getCurrentIndex();
    await expect(executeCanvasTool("build_layout", { parentId: parent.layerId, nodes: [node()] })).rejects.toThrow(/locked/);
    expect(JSON.stringify(doc)).toBe(before);
    expect(history.getCurrentIndex()).toBe(beforeIndex);
    expect(doc.nodes).toHaveLength(1);
  });

  it("revalidates a parent that disappears during the build and preserves the deletion", async () => {
    const parent = await executeCanvasTool("create_frame", node("frame"));
    const beforeIndex = history.getCurrentIndex();
    let renders = 0;
    editor.requestRender.mockImplementation(() => {
      if (++renders === 1) doc = { ...doc, nodes: doc.nodes.filter(item => item.id !== parent.layerId) };
    });
    await expect(executeCanvasTool("build_layout", { parentId: parent.layerId, nodes: [node(), node()] })).rejects.toThrow(/parentId/);
    expect(doc.nodes.some(item => item.id === parent.layerId)).toBe(false);
    expect(doc.nodes.filter(item => item.parentId === parent.layerId)).toHaveLength(0);
    expect(history.getCurrentIndex()).toBe(beforeIndex);
    expect(history.isMuted()).toBe(false);
  });

  it("rolls back when the caller aborts between nodes and releases the batch", async () => {
    const controller = new AbortController();
    const before = JSON.stringify(doc), beforeIndex = history.getCurrentIndex();
    let renders = 0;
    editor.requestRender.mockImplementation(() => { if (++renders === 1) controller.abort(); });
    await expect(executeCanvasTool("build_layout", { nodes: plan(5) }, { signal: controller.signal }))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(JSON.stringify(doc)).toBe(before);
    expect(history.getCurrentIndex()).toBe(beforeIndex);
    expect(history.isMuted()).toBe(false);
    editor.requestRender.mockImplementation(() => {});
    await executeCanvasTool("build_layout", { nodes: [node()] });
    expect(history.getCurrentIndex()).toBe(beforeIndex + 1);
  });

  it("restores the exact selection after a mid-build failure", async () => {
    await executeCanvasTool("build_layout", { nodes: [node(), node()] });
    const existing = doc.nodes.map(item => item.id);
    editor.selectExactly(existing);
    const before = JSON.stringify(doc), beforeIndex = history.getCurrentIndex();
    const original = editor.updateNode; let calls = 0;
    editor.updateNode = (...args) => {
      if (++calls === 3) throw new Error("injected-selection-failure");
      return original(...args);
    };
    try {
      await expect(executeCanvasTool("build_layout", { nodes: [node(), node()] })).rejects.toThrow("injected-selection-failure");
    } finally { editor.updateNode = original; }
    expect(editor.getSelectedIds()).toEqual(existing);
    expect(JSON.stringify(doc)).toBe(before);
    expect(history.getCurrentIndex()).toBe(beforeIndex);
  });

  it("rolls back only this build and keeps a concurrent edit to an existing sibling", async () => {
    await executeCanvasTool("build_layout", { nodes: [node("rect", { name: "Sibling" })] });
    const sibling = doc.nodes[0];
    const beforeIndex = history.getCurrentIndex();
    let renders = 0;
    editor.requestRender.mockImplementation(() => {
      if (++renders === 1) {
        doc = { ...doc, nodes: doc.nodes.map(item => item.id === sibling.id ? { ...item, x: 777, fill: "#123456" } : item) };
      }
    });
    const original = editor.updateNode; let calls = 0;
    editor.updateNode = (...args) => {
      if (++calls === 2) throw new Error("injected-sibling-failure");
      return original(...args);
    };
    try {
      await expect(executeCanvasTool("build_layout", { nodes: [node(), node()] })).rejects.toThrow("injected-sibling-failure");
    } finally { editor.updateNode = original; }
    expect(doc.nodes).toHaveLength(1);
    expect(doc.nodes[0]).toMatchObject({ id: sibling.id, x: 777, fill: "#123456" });
    expect(history.getCurrentIndex()).toBe(beforeIndex);
  });

  it("keeps receipts unique when the same plan is built twice", async () => {
    const args = { nodes: plan(10) };
    const first = await executeCanvasTool("build_layout", args);
    const second = await executeCanvasTool("build_layout", args);
    const ids = [...first.created, ...second.created].map(item => item.id);
    expect(new Set(ids).size).toBe(20);
    expect(doc.nodes).toHaveLength(20);
    expect(history.getCurrentIndex()).toBe(2);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { runAgentTurn } from "../../src/canvas/agent/canvas_agent.js";
import { CANVAS_TOOL_SCHEMAS, executeCanvasTool } from "../../src/canvas/agent/canvas_tools.js";
import { createDocument } from "../../src/canvas/editor/scene_model.js";
import { updateNode, updateNodes } from "../../src/canvas/editor/doc_ops_nodes.js";
import { createDrawingShapesApi } from "../../src/canvas/editor/drawing_api_shapes.js";
import { createHistory } from "../../src/canvas/editor/editor_history.js";

// Headless synthetic canvas: real drawing/undo helpers, no browser, no model.
function canvas(canvasId = "canvas-regression") {
  let doc = createDocument(800, 600, "#ffffff", { canvasId });
  let selected = [];
  const history = createHistory();
  history.reset({ doc: JSON.stringify(doc) });
  const commits = [];
  const commit = name => {
    commits.push(name);
    history.push({ doc: JSON.stringify(doc) }, name);
  };
  const getDoc = () => doc;
  const setDoc = (next, options = {}) => {
    doc = next;
    if (options.commit !== false) commit(options.name);
  };
  const select = ids => { selected = [...ids]; };
  const editor = {
    ...createDrawingShapesApi({ getDoc, setDoc, selectMany: select }),
    getDoc,
    getDocument: getDoc,
    setDoc,
    getNode: id => doc.nodes.find(node => node.id === id),
    getSelectedIds: () => selected,
    selectExactly: select,
    selectionUnits: () => selected.map(id => ({ id })),
    updateNode: (id, patch) => setDoc(updateNode(doc, id, patch)),
    updateNodes: updates => setDoc(updateNodes(doc, updates)),
    beginBatch: history.beginBatch,
    endBatch: history.endBatch,
    commit,
    undo: () => { doc = JSON.parse(history.undo().doc); },
    redo: () => { doc = JSON.parse(history.redo().doc); },
    exportNodePng: id => {
      const node = doc.nodes.find(item => item.id === id);
      return node?.kind === "image"
        ? { width: 12, height: 8, toDataURL: () => "data:image/png;base64,AAAA" }
        : null;
    },
    exportPngCanvas: () => ({ width: 24, height: 16, toDataURL: () => "data:image/png;base64,BBBB" }),
  };
  vi.stubGlobal("window", Object.assign(new EventTarget(), { __vooEditor: editor }));
  return { editor, getDoc, commits };
}

const call = (name, args = {}, id = name) => ({ id, name, arguments: JSON.stringify(args) });
const tools = CANVAS_TOOL_SCHEMAS.filter(tool =>
  ["build_layout", "mutate_layer_text", "inspect_layout", "capture_canvas"].includes(tool.function.name));

function turn(editor, steps, maxSteps = 4) {
  const step = value => Array.isArray(value) ? { text: "", toolCalls: value } : value;
  return runAgentTurn({
    editor,
    userText: "Create a card",
    config: { model: "gpt-6.3-astra" },
    history: [],
    tools,
    executeTool: executeCanvasTool,
    maxSteps,
    streamStep: async () => {
      const next = steps.shift();
      if (typeof next === "function") return step(next());
      return step(next ?? { text: "done", toolCalls: [] });
    },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("agent recovery regressions", () => {
  it("rejects an invalid build_layout before writing, then accepts the corrected tree", async () => {
    const { editor, getDoc } = canvas();
    const canvasId = getDoc().canvasId;

    await expect(executeCanvasTool("build_layout", {
      nodes: [{ type: "rect", name: "Bad child owner", x: 0, y: 0, width: 10, height: 10, children: [] }],
    }, { editor })).rejects.toMatchObject({ code: "agentInvalidArgs" });
    expect(getDoc().nodes).toEqual([]);
    expect(getDoc().canvasId).toBe(canvasId);

    const result = await executeCanvasTool("build_layout", {
      nodes: [{
        type: "frame", name: "Card", x: 0, y: 0, width: 320, height: 200,
        children: [{ type: "text", name: "Title", x: 16, y: 16, width: 120, height: 24, text: "Hello" }],
      }],
    }, { editor });

    expect(result.count).toBe(2);
    expect(getDoc().canvasId).toBe(canvasId);
    expect(getDoc().nodes.map(node => node.name)).toEqual(["Card", "Title"]);
    expect(getDoc().nodes[1].parentId).toBe(getDoc().nodes[0].id);
  });

  it("reports a stale capture id as agentNodeNotFound and captures the live image id", async () => {
    const { editor, getDoc } = canvas();
    editor.setDoc({
      ...getDoc(),
      nodes: [{ id: "image-live", kind: "image", name: "Live image", x: 0, y: 0, width: 12, height: 8 }],
    });

    await expect(executeCanvasTool("capture_canvas", { layerId: "image-stale" }, { editor }))
      .rejects.toMatchObject({ code: "agentNodeNotFound" });

    const capture = await executeCanvasTool("capture_canvas", { layerId: "image-live" }, { editor });
    expect(capture).toMatchObject({ ok: true, dataUrl: "data:image/png;base64,AAAA", width: 12, height: 8 });
  });

  it("keeps repeated read-only calls read-only: no document write and no history entry", async () => {
    const { editor, getDoc, commits } = canvas();
    const beforeDoc = getDoc();
    const beforeJson = JSON.stringify(beforeDoc);

    await turn(editor, [
      [call("inspect_layout")],
      [call("capture_canvas"), call("inspect_layout"), call("capture_canvas")],
      [call("inspect_layout")],
      { text: "done", toolCalls: [] },
    ]);

    expect(getDoc()).toBe(beforeDoc);
    expect(JSON.stringify(getDoc())).toBe(beforeJson);
    expect(commits).toEqual([]);
  });

  it("preserves document identity and partial edits when the step limit ends the turn", async () => {
    const { editor, getDoc, commits } = canvas();
    const canvasId = getDoc().canvasId;
    const before = JSON.stringify(getDoc());
    let textId = null;

    const result = turn(editor, [
      [call("build_layout", {
        nodes: [{
          type: "frame", name: "Card", x: 0, y: 0, width: 320, height: 200,
          children: [{ type: "text", name: "Title", x: 16, y: 16, width: 120, height: 24, text: "Before" }],
        }],
      })],
      () => {
        textId = getDoc().nodes.find(node => node.kind === "text").id;
        return [call("mutate_layer_text", { layerId: textId, patch: { text: "After" } })];
      },
      [call("inspect_layout")],
    ], 3);

    await expect(result).rejects.toMatchObject({ code: "agentStepLimit" });
    expect(getDoc().canvasId).toBe(canvasId);
    expect(getDoc().nodes).toHaveLength(2);
    expect(getDoc().nodes.find(node => node.id === textId).text).toBe("After");
    expect(commits.filter(Boolean)).toEqual(["AI: Agent turn (failed)"]);

    editor.undo();
    expect(JSON.stringify(getDoc())).toBe(before);
    editor.redo();
    expect(getDoc().canvasId).toBe(canvasId);
    expect(getDoc().nodes.find(node => node.id === textId).text).toBe("After");
  });

  it("surfaces a transport loss as its own error, not a step limit, and keeps completed edits", async () => {
    const { editor, getDoc, commits } = canvas();
    const canvasId = getDoc().canvasId;

    const result = turn(editor, [
      [call("build_layout", {
        nodes: [{ type: "rect", name: "Kept", x: 0, y: 0, width: 40, height: 20 }],
      })],
      () => { throw new Error("bridge closed"); },
    ], 4);

    await expect(result).rejects.toThrow("bridge closed");
    await expect(result).rejects.not.toMatchObject({ code: "agentStepLimit" });
    expect(getDoc().canvasId).toBe(canvasId);
    expect(getDoc().nodes.map(node => node.name)).toEqual(["Kept"]);
    expect(commits.filter(Boolean)).toEqual(["AI: Agent turn (failed)"]);
  });
});

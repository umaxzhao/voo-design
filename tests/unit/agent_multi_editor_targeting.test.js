import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executeCanvasTool } from "../../src/canvas/agent/canvas_tools.js";
import { useDesignStore } from "../../src/store/design_store.js";

/**
 * Multi-bot / multi-artboard sessions can have more than one editor engine
 * alive at once. `window.__vooEditor` is only the most recently mounted one
 * (see use_editor_engine.js), so a tool that reads the global singleton can
 * inspect a different, empty document than the bot whose panel is running.
 * The canonical resolver already forbids implicit singleton reads for
 * multi-board commands (editor/editor_target_resolver.js).
 */

function makeDoc(id, nodes = []) {
  return { id, canvasId: `canvas_${id}`, width: 1200, height: 800, nodes };
}

function makeEngine(doc) {
  return {
    getDoc: () => doc,
    getDocument: () => doc,
    getNode: (id) => doc.nodes.find((node) => node.id === id) ?? null,
    getSelectedId: () => null,
    getSelected: () => null,
  };
}

describe("canvas tools read the explicitly targeted editor", () => {
  let previousWindow;
  let activeEngine;

  beforeEach(() => {
    previousWindow = globalThis.window;
    const activeDoc = makeDoc("doc_active", [
      {
        id: "qa-dot",
        name: "QA-dot",
        kind: "ellipse",
        type: "ellipse",
        x: 10,
        y: 20,
        width: 120,
        height: 120,
      },
    ]);
    const otherDoc = makeDoc("doc_other", []);
    activeEngine = makeEngine(activeDoc);
    const otherEngine = makeEngine(otherDoc);
    globalThis.window = {
      // Last mounted editor wins the singleton; it is not necessarily the
      // editor owned by the bot whose agent turn is running.
      __vooEditor: otherEngine,
      __vooEditors: { "page-other": otherEngine, "page-active": activeEngine },
    };
  });

  afterEach(() => {
    globalThis.window = previousWindow;
    useDesignStore.setState({ editorBridges: {}, editingNodeId: null });
  });

  it("inspect_layer_tree inspects the editor passed in the tool context", async () => {
    const result = await executeCanvasTool(
      "inspect_layer_tree",
      {},
      { editor: activeEngine },
    );
    expect(result.totalCount).toBe(1);
    expect(result.layers?.[0]?.name).toBe("QA-dot");
  });

  it("resolves the bridge of the page being edited without an explicit editor", async () => {
    const bridges = {
      "page-active": { engine: activeEngine },
      "page-other": { engine: globalThis.window.__vooEditor },
    };
    useDesignStore.setState({ editorBridges: bridges, editingNodeId: "page-active" });
    const result = await executeCanvasTool("inspect_layer_tree", {});
    expect(result.totalCount).toBe(1);
    expect(result.layers?.[0]?.name).toBe("QA-dot");
  });

  it("find_layers searches the editor passed in the tool context", async () => {
    const result = await executeCanvasTool(
      "find_layers",
      { name: "QA-dot" },
      { editor: activeEngine },
    );
    expect(result.layers.map((layer) => layer.id)).toEqual(["qa-dot"]);
  });
});

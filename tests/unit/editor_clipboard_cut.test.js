import { describe, expect, it, vi } from "vitest";
import { createClipboard } from "../../src/canvas/editor/editor_clipboard.js";
import { handleModifierShortcut } from "../../src/canvas/editor-shortcut-modifiers.js";
import {
  createDocument,
  createImageNode,
  createRectNode,
} from "../../src/canvas/editor/scene_model.js";

describe("layer clipboard cut", () => {
  it("copies and removes the selected object, then clears its selection", async () => {
    let doc = createDocument(400, 300);
    const node = createRectNode({
      x: 20,
      y: 30,
      width: 80,
      height: 50,
      fill: "#ff0000",
    });
    doc.nodes.push(node);
    let selectedIds = [node.id];
    const clipboard = createClipboard({
      getDoc: () => doc,
      setDoc: (next) => { doc = next; },
      selection: { getIds: () => selectedIds },
      selectMany: (ids) => { selectedIds = ids; },
      select: (id) => { selectedIds = id ? [id] : []; },
      removeIds: (ids) => {
        const removed = new Set(ids);
        const nodes = doc.nodes.filter((candidate) => !removed.has(candidate.id));
        if (nodes.length === doc.nodes.length) return false;
        doc = { ...doc, nodes };
        return true;
      },
      getPixelSelection: () => null,
      layerFromSelection: () => {},
      extractSelectionImageNode: () => null,
      deleteSelectionPixels: () => {},
      exportSelectionPng: () => null,
      maskTools: {},
      getViewportCenter: () => ({ x: 200, y: 150 }),
    });

    await clipboard.cutSelected();

    expect(doc.nodes).toEqual([]);
    expect(selectedIds).toEqual([]);
    expect(clipboard.hasLayerClipboard()).toBe(true);
  });

  it("routes Cmd+C and Cmd+X on an active pixel selection to engine.copy() and engine.cut()", () => {
    const copy = vi.fn();
    const cut = vi.fn();
    const engine = {
      getPixelSelection: () => ({ nodeId: "img-1", contours: [[[0, 0], [10, 0], [10, 10]]] }),
      copy,
      cut,
    };
    const origWindow = globalThis.window;
    globalThis.window = { getSelection: () => ({ toString: () => "" }) };
    try {
      const preventCopy = vi.fn();
      handleModifierShortcut(
        { metaKey: true, code: "KeyC", altKey: false, preventDefault: preventCopy },
        { engine, targetNodeIdRef: { current: null } },
      );
      expect(preventCopy).toHaveBeenCalled();
      expect(copy).toHaveBeenCalledTimes(1);

      const preventCut = vi.fn();
      handleModifierShortcut(
        { metaKey: true, code: "KeyX", altKey: false, preventDefault: preventCut },
        { engine, targetNodeIdRef: { current: null } },
      );
      expect(preventCut).toHaveBeenCalled();
      expect(cut).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.window = origWindow;
    }
  });

  it("copies a pixel selection region and pastes it via both internal and system image clipboard", async () => {
    let doc = createDocument(427, 640);
    const sourceImage = createImageNode({ x: 0, y: 0, width: 427, height: 640, imageId: "img-sheet" });
    doc.nodes.push(sourceImage);
    let selectedIds = [sourceImage.id];
    let pixelSelection = { nodeId: sourceImage.id, contours: [[[10, 10], [120, 10], [120, 130], [10, 130]]] };
    const extractedNode = createImageNode({ x: 10, y: 10, width: 110, height: 120, imageId: "img-crop-copy" });
    const fakeBlob = new Blob(["png"], { type: "image/png" });

    const origNav = globalThis.navigator;
    const origClipboardItem = globalThis.ClipboardItem;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { clipboard: { write: vi.fn(async () => {}) } },
    });
    globalThis.ClipboardItem = class ClipboardItem {
      constructor(map) { this.map = map; }
    };

    try {
      const clipboard = createClipboard({
        getDoc: () => doc,
        setDoc: (next) => { doc = next; },
        selection: { getIds: () => selectedIds },
        selectMany: (ids) => { selectedIds = ids; },
        select: (id) => { selectedIds = id ? [id] : []; },
        removeIds: () => false,
        getPixelSelection: () => pixelSelection,
        clearPixelSelection: () => { pixelSelection = null; },
        layerFromSelection: () => {},
        extractSelectionImageNode: async () => ({ newNode: extractedNode, blob: fakeBlob }),
        deleteSelectionPixels: async () => {},
        exportSelectionPng: () => null,
        maskTools: {},
        getViewportCenter: () => ({ x: 200, y: 300 }),
      });

      await clipboard.copySelected();
      expect(clipboard.hasLayerClipboard()).toBe(true);

      // External non-image clipboard data must not be hijacked
      const externalTextClipboard = {
        items: [{ type: "text/plain" }],
        files: [],
        getData: () => "hello",
      };
      expect(clipboard.paste(externalTextClipboard)).toBe(false);

      // Browser paste event carrying our copied PNG pastes the exact extracted region node
      const imageClipboard = {
        items: [{ type: "image/png" }],
        files: [],
        getData: () => "",
      };
      expect(clipboard.paste(imageClipboard)).toBe(true);
      expect(doc.nodes).toHaveLength(2);
      const pastedNode = doc.nodes[1];
      expect(pastedNode.imageId).toBe("img-crop-copy");
      expect(pastedNode.width).toBe(110);
      expect(pastedNode.height).toBe(120);
      expect(selectedIds).toEqual([pastedNode.id]);
      expect(pixelSelection).toBeNull();
    } finally {
      Object.defineProperty(globalThis, "navigator", { configurable: true, value: origNav });
      globalThis.ClipboardItem = origClipboardItem;
    }
  });
});

import { describe, it, expect, beforeEach, vi } from "vitest";

if (!globalThis.window) {
  globalThis.window = globalThis;
}
if (!globalThis.document) {
  globalThis.document = {
    createElement: vi.fn(),
    body: { appendChild: vi.fn(), removeChild: vi.fn() },
  };
}

import { useDesignStore } from "../../src/store/design_store.js";
import { saveVooProject, openVooProject } from "../../src/canvas/store/project_io.js";
import { isValidVooFile, VOO_SHARED_PAGE_NODES_VERSION } from "../../electron/voo_format.js";
import { decodeVooBinary, isVooBinary } from "../../src/canvas/store/voo_binary.js";
import { useEditorAutosave } from "../../src/canvas/components/editor_hooks/use_editor_autosave.js";
import { parseFigFile } from "../../src/canvas/figma/fig-file.js";

describe("Photoshop-style .voo File Save Mechanism", () => {
  beforeEach(() => {
    // Reset store state before each test
    useDesignStore.setState({
      editingNodeId: "page-1",
      editingNodeIds: ["page-1"],
      nodes: [
        {
          id: "page-1",
          type: "imageEditor",
          position: { x: 0, y: 0 },
          data: {
            label: "Design 1",
            canvasType: "design",
            sceneDoc: {
              version: 1,
              width: 1200,
              height: 800,
              nodes: [
                { id: "rect-1", kind: "shape", shape: "rect", x: 10, y: 10, width: 100, height: 100 },
              ],
            },
          },
        },
      ],
      editorArtboardLayouts: {
        "page-1": { x: 0, y: 0, width: 1200, height: 800 },
      },
      editorCamera: { panX: 0, panY: 0, zoom: 1 },
      filePath: null,
      fileHandle: null,
      fileName: "Untitled.voo",
      isDirty: false,
      images: {},
    });

    delete window.electronAPI;
  });

  it("by default, document is unsaved with no file path", () => {
    const state = useDesignStore.getState();
    expect(state.filePath).toBeNull();
    expect(state.fileName).toBe("Untitled.voo");
    expect(state.isDirty).toBe(false);
  });

  it("useEditorAutosave in disabled mode performs no background writes or errors", async () => {
    const setError = vi.fn();
    let saver;
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    function AutosaveHarness() {
      saver = useEditorAutosave({
      enginesRef: { current: new Map() },
      snapshotsRef: { current: new Map() },
      nodeIds: ["page-1"],
      disabled: true,
      setApplyError: setError,
      });
      return null;
    }
    renderToStaticMarkup(React.createElement(AutosaveHarness));

    expect(saver.needsSave()).toBe(false);
    expect(saver.hasUnsaved()).toBe(false);
    await saver.flush();
    expect(setError).not.toHaveBeenCalled();
  });

  it("first save (Ctrl+S) prompts user with save dialog in Electron and saves .voo", async () => {
    let writtenPath = null;
    let writtenContent = null;

    window.electronAPI = {
      saveFileDialog: vi.fn().mockResolvedValue("/Users/test/Documents/MyDesign.voo"),
      writeFileBytes: vi.fn().mockImplementation(async (path, bytes) => {
        writtenPath = path;
        writtenContent = bytes;
        return true;
      }),
    };

    const res = await saveVooProject({
      store: useDesignStore.getState(),
      saveAs: false,
    });

    expect(window.electronAPI.saveFileDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: "Untitled.voo",
        filters: [{ name: "VOO Create Document", extensions: ["voo"] }],
      }),
    );
    expect(window.electronAPI.writeFileBytes).toHaveBeenCalled();
    expect(writtenPath).toBe("/Users/test/Documents/MyDesign.voo");

    expect(isVooBinary(writtenContent)).toBe(true);
    const parsed = decodeVooBinary(writtenContent);
    expect(isValidVooFile(parsed)).toBe(true);
    expect(parsed.format).toBe("voo-editor");
    // The focused page shares the document root's node array, so the header is
    // written in the version that old decoders refuse instead of opening empty.
    expect(parsed.version).toBe(VOO_SHARED_PAGE_NODES_VERSION);
    expect(parsed.document.pages).toHaveLength(1);

    const state = useDesignStore.getState();
    expect(state.filePath).toBe("/Users/test/Documents/MyDesign.voo");
    expect(state.fileName).toBe("MyDesign.voo");
    expect(state.isDirty).toBe(false);
  });

  it("subsequent save (Ctrl+S) directly saves to existing filePath without dialog", async () => {
    useDesignStore.setState({
      filePath: "/Users/test/Documents/MyDesign.voo",
      fileName: "MyDesign.voo",
      isDirty: true,
    });

    window.electronAPI = {
      saveFileDialog: vi.fn(),
      writeFileBytes: vi.fn().mockResolvedValue(true),
    };

    const res = await saveVooProject({
      store: useDesignStore.getState(),
      saveAs: false,
    });

    expect(window.electronAPI.saveFileDialog).not.toHaveBeenCalled();
    expect(window.electronAPI.writeFileBytes).toHaveBeenCalledWith(
      "/Users/test/Documents/MyDesign.voo",
      expect.any(Uint8Array),
    );
    expect(useDesignStore.getState().isDirty).toBe(false);
  });

  it("Save As (Ctrl+Shift+S) always prompts save dialog even if filePath exists", async () => {
    useDesignStore.setState({
      filePath: "/Users/test/Documents/Original.voo",
      fileName: "Original.voo",
      isDirty: false,
    });

    window.electronAPI = {
      saveFileDialog: vi.fn().mockResolvedValue("/Users/test/Documents/Copy.voo"),
      writeFileBytes: vi.fn().mockResolvedValue(true),
    };

    const res = await saveVooProject({
      store: useDesignStore.getState(),
      saveAs: true,
    });

    expect(window.electronAPI.saveFileDialog).toHaveBeenCalled();
    expect(window.electronAPI.writeFileBytes).toHaveBeenCalledWith(
      "/Users/test/Documents/Copy.voo",
      expect.any(Uint8Array),
    );
    expect(useDesignStore.getState().filePath).toBe("/Users/test/Documents/Copy.voo");
    expect(useDesignStore.getState().fileName).toBe("Copy.voo");
  });

  it("exports a Figma file without changing the working VOO path or dirty state", async () => {
    const page = useDesignStore.getState().nodes[0];
    useDesignStore.setState({
      nodes: [{ ...page, data: { ...page.data, sceneDoc: { ...page.data.sceneDoc, nodes: [] } } }],
      filePath: "/Users/test/Documents/Working.voo",
      fileName: "Working.voo",
      isDirty: true,
    });
    let writtenBytes = null;
    window.electronAPI = {
      saveFileDialog: vi.fn().mockResolvedValue("/Users/test/Documents/Working.fig"),
      writeFileBytes: vi.fn().mockImplementation(async (_path, bytes) => {
        writtenBytes = bytes;
      }),
    };

    const res = await saveVooProject({
      store: useDesignStore.getState(),
      saveAs: true,
      formatOverride: "fig",
    });

    expect(window.electronAPI.saveFileDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: "Working.fig",
        filters: [{ name: "Figma", extensions: ["fig"] }],
      }),
    );
    expect(res).toMatchObject({ success: true, fileName: "Working.fig" });
    expect(writtenBytes.subarray(0, 4)).toEqual(new Uint8Array([0x50, 0x4b, 0x03, 0x04]));
    expect((await parseFigFile(writtenBytes)).message.nodeChanges.some((node) => node.type === "CANVAS")).toBe(true);
    expect(useDesignStore.getState()).toMatchObject({
      filePath: "/Users/test/Documents/Working.voo",
      fileName: "Working.voo",
      isDirty: true,
    });
  });

  it("opens a .voo file and hydrates multi-page document cleanly", async () => {
    const testVooData = {
      format: "voo-editor",
      version: 2,
      kind: "design",
      document: {
        version: 1,
        width: 1920,
        height: 1080,
        nodes: [],
        pages: [
          {
            id: "imported-page-1",
            label: "Poster Artboard",
            canvasType: "design",
            sceneDoc: { version: 1, width: 1920, height: 1080, nodes: [] },
          },
          {
            id: "imported-page-2",
            label: "Mobile Variant",
            canvasType: "design",
            sceneDoc: { version: 1, width: 750, height: 1334, nodes: [] },
          },
        ],
        editorArtboardLayouts: {
          "imported-page-1": { x: 0, y: 0, width: 1920, height: 1080 },
          "imported-page-2": { x: 2100, y: 0, width: 750, height: 1334 },
        },
      },
      assets: {},
    };

    // Legacy JSON .voo files stay readable next to the binary container.
    const file = {
      name: "PosterProject.voo",
      arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(testVooData)).buffer,
    };

    const res = await openVooProject({
      store: useDesignStore.getState(),
      fileOrPath: file,
    });

    expect(res.success).toBe(true);
    const updated = useDesignStore.getState();
    expect(updated.nodes).toHaveLength(2);
    expect(updated.nodes[0].data.label).toBe("Poster Artboard");
    expect(updated.nodes[1].data.label).toBe("Mobile Variant");
    expect(updated.fileName).toBe("PosterProject.voo");
    expect(updated.isDirty).toBe(false);
  });

  it("saves a binary .voo and opens the same bytes back to the same pages", async () => {
    let savedBytes = null;
    window.electronAPI = {
      saveFileDialog: vi.fn().mockResolvedValue("/Users/test/Documents/RoundTrip.voo"),
      writeFileBytes: vi.fn().mockImplementation(async (_path, bytes) => {
        savedBytes = bytes;
        return true;
      }),
    };
    await saveVooProject({ store: useDesignStore.getState(), saveAs: false });
    const pagesBefore = useDesignStore.getState().nodes.length;

    useDesignStore.setState({ nodes: [], editingNodeIds: [], editingNodeId: null });
    const file = {
      name: "RoundTrip.voo",
      arrayBuffer: async () => savedBytes.buffer.slice(savedBytes.byteOffset, savedBytes.byteOffset + savedBytes.byteLength),
    };
    const res = await openVooProject({ store: useDesignStore.getState(), fileOrPath: file });

    expect(res.success).toBe(true);
    expect(useDesignStore.getState().nodes).toHaveLength(pagesBefore);
    const reopened = useDesignStore.getState().nodes[0].data.editorDoc;
    expect(reopened.nodes).toHaveLength(2);
    expect(reopened.nodes[0]).toMatchObject({ isFrame: true, width: 1200, height: 800 });
    expect(reopened.nodes[1]).toMatchObject({ id: "rect-1", x: 10, y: 10, width: 100, height: 100, parentId: reopened.nodes[0].id });
    await saveVooProject({ store: useDesignStore.getState(), saveAs: false });
    await openVooProject({ store: useDesignStore.getState(), fileOrPath: file });
    expect(useDesignStore.getState().nodes[0].data.editorDoc).toEqual(reopened);
  });
});

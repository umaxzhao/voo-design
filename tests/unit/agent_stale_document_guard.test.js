import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executeCanvasTool } from "../../src/canvas/agent/canvas_tools.js";
import { readDocumentRevision } from "../../src/canvas/agent/document_revision.js";

let doc;
let editor;
let history;
let revision;

beforeEach(() => {
  doc = { width: 500, height: 400, nodes: [{ id: "cta", kind: "rect", name: "CTA", fill: "#3b82f6", x: 10, y: 10, width: 80, height: 40 }] };
  history = [{ id: "h_1" }];
  revision = 1;
  editor = {
    getNode: (id) => doc.nodes.find((node) => node.id === id) ?? null,
    getDocument: () => doc,
    getDoc: () => doc,
    updateNode: (id, patch) => {
      doc = { ...doc, nodes: doc.nodes.map((node) => node.id === id ? { ...node, ...patch } : node) };
    },
    commitEditorDocument: vi.fn(() => {
      revision += 1;
      history = [...history, { id: `h_${revision}` }];
    }),
    getHistoryEntries: () => history,
    getCurrentHistoryIndex: () => history.length - 1,
  };
  vi.stubGlobal("window", { __vooEditor: editor, dispatchEvent: vi.fn() });
  vi.stubGlobal("CustomEvent", class { constructor(type, options) { this.type = type; this.detail = options?.detail; } });
});
afterEach(() => vi.unstubAllGlobals());

const fill = () => doc.nodes.find((node) => node.id === "cta").fill;

describe("stale agent base guard", () => {
  it("rejects a second concurrent write from the same base revision", async () => {
    const base = readDocumentRevision(editor);
    const windowA = { editor, documentRevision: base };
    const windowB = { editor, documentRevision: base };

    await executeCanvasTool("mutate_layer_style", { layerId: "cta", patch: { fill: "#ef4444" } }, windowA);
    expect(fill()).toBe("#ef4444");

    await expect(
      executeCanvasTool("mutate_layer_style", { layerId: "cta", patch: { fill: "#22c55e" } }, windowB),
    ).rejects.toMatchObject({ code: "agentStaleDocument" });
    expect(fill()).toBe("#ef4444");
    const staleEvent = globalThis.window.dispatchEvent.mock.calls
      .map(([event]) => event)
      .find((event) => event?.type === "voo:agent-stale-document");
    expect(staleEvent?.detail).toEqual({
      expectedRevision: base,
      actualRevision: readDocumentRevision(editor),
    });
    // The token is refreshed, so a retry after re-inspecting can proceed.
    expect(windowB.documentRevision).toBe(readDocumentRevision(editor));

    await executeCanvasTool("mutate_layer_style", { layerId: "cta", patch: { fill: "#22c55e" } }, windowB);
    expect(fill()).toBe("#22c55e");
  });

  it("keeps read-only tools available on a stale base", async () => {
    const tree = await executeCanvasTool(
      "inspect_layer_tree",
      {},
      { editor, documentRevision: "h_outdated" },
    );
    expect(tree.totalCount).toBe(1);
  });

  it("does not guard callers that never captured a revision", async () => {
    await executeCanvasTool("mutate_layer_style", { layerId: "cta", patch: { fill: "#ef4444" } }, { editor });
    await executeCanvasTool("mutate_layer_style", { layerId: "cta", patch: { fill: "#22c55e" } }, { editor });
    expect(fill()).toBe("#22c55e");
  });
});

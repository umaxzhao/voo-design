import { describe, expect, it } from "vitest";
import { presentationHistoryTarget } from "../../src/canvas/presentation/presentation-history.js";

// Dogfooding repro: docs/qa/dogfood-flows.md, flow 12.
// The store records page management as `page.*` undo entries, but the
// Cmd/Ctrl+Z router only knew the older workflow action ids, so the shortcut
// went to the page engine instead of the store undo stack.

const engineWith = (timestamps = [100], { canUndo = true, canRedo = true } = {}) => ({
  canUndo: () => canUndo,
  canRedo: () => canRedo,
  getCurrentHistoryIndex: () => timestamps.length - 1,
  getHistoryEntries: () => timestamps.map((timestamp) => ({ timestamp })),
});

describe("page management undo routing", () => {
  for (const actionId of ["page.delete", "page.rename", "page.reorder"]) {
    it(`routes ${actionId} to the workflow undo stack`, () => {
      const entry = { actionId, undo: () => {}, redo: () => {} };
      expect(presentationHistoryTarget({ undoStack: [entry], redoStack: [] }, null, engineWith(), "undo", [])).toBe("workflow");
      expect(presentationHistoryTarget({ undoStack: [], redoStack: [entry] }, null, engineWith(), "redo", [])).toBe("workflow");
    });
  }

  it("keeps an unrelated store entry on the editor path", () => {
    const entry = { actionId: "workflow.editor.createComponent", previousEditingNodeIds: ["elsewhere"] };
    expect(presentationHistoryTarget({ undoStack: [entry], redoStack: [] }, null, engineWith(), "undo", ["page-1"])).toBe("editor");
  });
});

// Debounced draft autosave: after a durable write the caller must be able to
// clear the dirty indicator, but only when no newer edit arrived meanwhile.
import { describe, expect, it } from "vitest";
import { createEditorDraftSaver } from "../../src/canvas/components/editor_hooks/editor-autosave.js";

function fakeEngine(readDoc) {
  return {
    isDirty: () => true,
    serialise: readDoc,
    getRegions: () => [],
    flushTransforms: async () => {},
    flushPaints: async () => {},
    flushMasks: async () => {},
    hasUnpersistedPixels: () => false,
  };
}

function makeSaver({ readDoc, persist }) {
  const savedArgs = [];
  const saver = createEditorDraftSaver({
    getPages: () => [{ nodeId: "page-1", engine: fakeEngine(readDoc) }],
    persist,
    onSaved: (hasNewerChanges) => savedArgs.push(hasNewerChanges),
    schedule: () => 0,
    cancel: () => {},
  });
  return { saver, savedArgs };
}

describe("editor draft autosave", () => {
  it("reports a clean save when nothing changed during the write", async () => {
    const doc = { nodes: [1] };
    const { saver, savedArgs } = makeSaver({
      readDoc: () => doc,
      persist: async () => {},
    });
    await saver.flush();
    expect(savedArgs).toEqual([false]);
  });

  it("reports newer edits that arrived while the write was in flight", async () => {
    let doc = { nodes: [1] };
    const { saver, savedArgs } = makeSaver({
      readDoc: () => doc,
      persist: async () => {
        doc = { nodes: [1, 2] };
      },
    });
    await saver.flush();
    expect(savedArgs).toEqual([true]);
  });
});

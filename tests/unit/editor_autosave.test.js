// Debounced draft autosave: after a durable write the caller must be able to
// clear the dirty indicator, but only when no newer edit arrived meanwhile.
import { describe, expect, it } from "vitest";
import { createEditorDraftSaver } from "../../src/canvas/components/editor_hooks/editor-autosave.js";

function fakeEngine(readDoc, marks = { count: 0 }) {
  return {
    isDirty: () => true,
    serialise: readDoc,
    markApplied: () => { marks.count += 1; },
    getRegions: () => [],
    flushTransforms: async () => {},
    flushPaints: async () => {},
    flushMasks: async () => {},
    hasUnpersistedPixels: () => false,
  };
}

function makeSaver({ readDoc, persist }) {
  const savedArgs = [];
  const marks = { count: 0 };
  const saver = createEditorDraftSaver({
    getPages: () => [{ nodeId: "page-1", engine: fakeEngine(readDoc, marks) }],
    persist,
    onSaved: (hasNewerChanges) => savedArgs.push(hasNewerChanges),
    schedule: () => 0,
    cancel: () => {},
  });
  return { saver, savedArgs, marks };
}

function countingEngine(getDoc, calls) {
  const engine = fakeEngine(() => {
    calls.count += 1;
    return getDoc();
  });
  engine.getDocument = getDoc;
  return engine;
}

describe("editor draft autosave", () => {
  it("reports a clean save when nothing changed during the write", async () => {
    const doc = { nodes: [1] };
    const { saver, savedArgs, marks } = makeSaver({
      readDoc: () => doc,
      persist: async () => {},
    });
    await saver.flush();
    expect(savedArgs).toEqual([false]);
    expect(marks.count).toBe(1);
  });

  it("reports newer edits that arrived while the write was in flight", async () => {
    let doc = { nodes: [1] };
    const { saver, savedArgs, marks } = makeSaver({
      readDoc: () => doc,
      persist: async () => {
        doc = { nodes: [1, 2] };
      },
    });
    await saver.flush();
    expect(savedArgs).toEqual([true]);
    // A newer edit is not durable yet: the engine must stay dirty.
    expect(marks.count).toBe(0);
  });

  it("serialises a page once per save cycle", async () => {
    const doc = { nodes: [1] };
    const calls = { count: 0 };
    const saver = createEditorDraftSaver({
      getPages: () => [{ nodeId: "page-1", engine: countingEngine(() => doc, calls) }],
      persist: async () => {},
      schedule: () => 0,
      cancel: () => {},
    });
    await saver.flush();
    // The signature computed for the write is reused by the post-write dirty
    // check and the queued follow-up check instead of serialising again.
    expect(calls.count).toBe(1);
  });

  it("serialises again only when the page changed during the write", async () => {
    let doc = { nodes: [1] };
    const calls = { count: 0 };
    const savedArgs = [];
    const saver = createEditorDraftSaver({
      getPages: () => [{ nodeId: "page-1", engine: countingEngine(() => doc, calls) }],
      persist: async () => {
        doc = { nodes: [1, 2] };
      },
      onSaved: (hasNewerChanges) => savedArgs.push(hasNewerChanges),
      schedule: () => 0,
      cancel: () => {},
    });
    await saver.flush();
    // One serialisation for the write, one for the changed snapshot.
    expect(calls.count).toBe(2);
    expect(savedArgs).toEqual([true]);
  });
});

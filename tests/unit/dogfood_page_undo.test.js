import { beforeEach, describe, expect, it } from "vitest";
import { useDesignStore } from "../../src/store/design_store.js";

// Dogfooding repro: docs/qa/dogfood-flows.md, flow 12.
// A user adds a page, then deletes it and presses Cmd/Ctrl+Z. Page operations
// (create/rename/reorder/delete) are plain store mutations and never reach the
// undo stack, so the deleted page does not come back.
// This test is expected to stay red until page mutations push undo entries.

const initial = useDesignStore.getInitialState();

beforeEach(() => useDesignStore.setState(initial, true));

describe("dogfood: page operations are undoable", () => {
  it("restores a deleted page through the store undo", () => {
    const store = () => useDesignStore.getState();
    const id = store().addEditorPage({ label: "Dogfood undo page" });
    store().deleteEditorPage(id);
    expect(store().nodes.some((node) => node.id === id)).toBe(false);

    expect(store().canUndo()).toBe(true);
    store().undo();
    expect(store().nodes.some((node) => node.id === id)).toBe(true);
  });
});

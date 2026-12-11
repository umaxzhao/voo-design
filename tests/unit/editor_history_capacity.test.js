import { describe, expect, it } from "vitest";
import { createHistory, MAX_HISTORY } from "../../src/canvas/editor/editor_history.js";

const snap = (n) => ({ doc: { nodes: [{ id: "n", x: n }] }, selectedIds: ["n"] });

describe("history capacity", () => {
  it("drops the oldest entry past the cap and keeps undo/redo coherent", () => {
    const history = createHistory();
    history.reset(snap(0));
    for (let i = 1; i <= MAX_HISTORY + 10; i += 1) history.push(snap(i));
    expect(history.getEntries()).toHaveLength(MAX_HISTORY);
    expect(history.getSnapshots()[0]).toEqual(snap(11));
    expect(history.getSnapshots().at(-1)).toEqual(snap(MAX_HISTORY + 10));
    expect(history.canRedo()).toBe(false);
    for (let i = 0; i < 5; i += 1) history.undo();
    expect(history.getCurrentIndex()).toBe(MAX_HISTORY - 6);
    for (let i = 0; i < 5; i += 1) history.redo();
    expect(history.getCurrentIndex()).toBe(MAX_HISTORY - 1);
    expect(history.canRedo()).toBe(false);
    expect(history.undo()).toEqual(snap(MAX_HISTORY + 9));
  });

  it("truncates the redo branch after an overflowed undo", () => {
    const history = createHistory();
    history.reset(snap(0));
    for (let i = 1; i <= MAX_HISTORY + 5; i += 1) history.push(snap(i));
    history.undo();
    history.undo();
    history.push(snap(999));
    expect(history.canRedo()).toBe(false);
    expect(history.getSnapshots().at(-1)).toEqual(snap(999));
    expect(history.getEntries().length).toBeLessThanOrEqual(MAX_HISTORY);
  });
});

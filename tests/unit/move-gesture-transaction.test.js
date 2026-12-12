import { describe, expect, it, vi } from "vitest";
import { createPointerKeyboard } from "../../src/canvas/editor/editor-pointer-bindings.js";
import { syncMoveDuplicate } from "../../src/canvas/editor/move-gesture-transaction.js";

it("only cancels capture lost by the active stage pointer", () => {
  const stage = {};
  let gesture = { kind: "move", pointerId: 7 };
  const onPointerUp = vi.fn(() => { gesture = null; });
  const { onLostPointerCapture } = createPointerKeyboard({ stage, getGesture: () => gesture, onPointerUp });
  onLostPointerCapture({ target: {}, pointerId: 7 });
  onLostPointerCapture({ target: stage, pointerId: 12 });
  expect(onPointerUp).not.toHaveBeenCalled();
  onLostPointerCapture({ target: stage, pointerId: 7 });
  onLostPointerCapture({ target: stage, pointerId: 7 });
  expect(onPointerUp).toHaveBeenCalledTimes(1);
  expect(onPointerUp).toHaveBeenCalledWith({ type: "pointercancel", pointerId: 7 });
});

describe("changing Alt during a drag", () => {
  function fixture() {
    const api = { restoreDocumentSession: vi.fn(), setGuides: vi.fn(), setIsolationGroupId: vi.fn() };
    const gesture = {
      kind: "move", id: "source", origins: [{ id: "source", x: 4.1, y: 3.8 }],
      moved: true, activeSnap: true, duplicated: false,
      rollbackState: { session: {}, isolationId: "parent" },
      beginDuplicate: vi.fn(g => {
        Object.assign(g, { id: "copy", origins: [], duplicated: true });
        return true;
      }),
    };
    return { api, gesture };
  }

  it("reuses a preview until the modifier changes, then restores exact origins", () => {
    const { api, gesture } = fixture();
    const origins = gesture.origins;
    expect(syncMoveDuplicate(api, gesture, true)).toBe(true);
    expect(syncMoveDuplicate(api, gesture, true)).toBe(true);
    expect(gesture.beginDuplicate).toHaveBeenCalledTimes(1);
    expect(gesture.id).toBe("copy");
    expect(syncMoveDuplicate(api, gesture, false)).toBe(true);
    expect(gesture.origins).toBe(origins);
    expect(gesture).toMatchObject({ id: "source", duplicated: false, activeSnap: false });
    expect(api.restoreDocumentSession).toHaveBeenCalledTimes(2);
    expect(api.setIsolationGroupId).toHaveBeenCalledWith("parent");
  });

  it("removes the preview without moving a protected source", () => {
    const { api, gesture } = fixture();
    gesture.duplicateOnly = true;
    expect(syncMoveDuplicate(api, gesture, true)).toBe(true);
    expect(syncMoveDuplicate(api, gesture, false)).toBe(false);
    expect(syncMoveDuplicate(api, gesture, false)).toBe(false);
    expect(gesture).toMatchObject({ id: "source", moved: false, duplicated: false });
    expect(api.setGuides).toHaveBeenCalledWith([]);
  });
});

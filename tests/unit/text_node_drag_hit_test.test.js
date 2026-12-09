import { describe, expect, it } from "vitest";
import { createPointerHitTester } from "../../src/canvas/editor/editor_pointer_hit_test.js";
import { NODE_KIND } from "../../src/canvas/editor/scene_model.js";

function makeHitTester(zoom = 0.21) {
  const viewport = { panX: 0, panY: 0, zoom };
  const api = {
    getViewport: () => viewport,
    getEffectiveNode: (node) => node,
    toDocPoint: (clientX, clientY) => ({
      x: (clientX - viewport.panX) / viewport.zoom,
      y: (clientY - viewport.panY) / viewport.zoom,
    }),
    getDocument: () => ({ nodes: [] }),
  };
  return createPointerHitTester({
    api,
    stage: null,
    screenPoint: (event) => ({ x: event.clientX, y: event.clientY }),
  });
}

describe("small text node drag vs handle hit testing", () => {
  it("prioritizes dragging inside a small text box at low zoom instead of grabbing corner handles", () => {
    const { nodeHandleUnder, rotateHandleUnder } = makeHitTester(0.21);
    const textNode = {
      id: "t1",
      kind: NODE_KIND.TEXT,
      x: 100,
      y: 100,
      width: 147,
      height: 40,
      rotation: 0,
    };
    // Center of text box in screen coordinates: (173.5 * 0.21, 120 * 0.21) = (36.435, 25.2)
    const insideEvent = { clientX: 173.5 * 0.21, clientY: 120 * 0.21 };
    expect(nodeHandleUnder(textNode, insideEvent)).toBeNull();
    expect(rotateHandleUnder(textNode, insideEvent)).toBeNull();

    // Clicking slightly outside the top-left corner still grabs the nw resize handle.
    const outsideCornerEvent = { clientX: 100 * 0.21 - 4, clientY: 100 * 0.21 - 4 };
    // At this zoom the handle set spans under 36px on screen, so it is not
    // painted; hit testing must not grab an invisible corner either.
    expect(nodeHandleUnder(textNode, outsideCornerEvent)).toBeNull();
  });

  it("prioritizes dragging inside a small text box at 100% zoom", () => {
    const { nodeHandleUnder, rotateHandleUnder } = makeHitTester(1);
    const textNode = {
      id: "t2",
      kind: NODE_KIND.TEXT,
      x: 200,
      y: 200,
      width: 80,
      height: 18,
      rotation: 0,
    };
    // Even near the left side inside the box, height (18px < 24px) keeps drag priority.
    const insideNearCorner = { clientX: 204, clientY: 209 };
    expect(nodeHandleUnder(textNode, insideNearCorner)).toBeNull();
    expect(rotateHandleUnder(textNode, insideNearCorner)).toBeNull();

    // Outside bottom-right corner still grabs se resize handle.
    const outsideSe = { clientX: 284, clientY: 222 };
    expect(nodeHandleUnder(textNode, outsideSe)).toBe("se");
  });
});

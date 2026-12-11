import { describe, expect, it } from "vitest";
import { screenToWorld, worldToScreen } from "../../src/canvas/editor/editor_pointer_pan_zoom.js";
import { nodeAtPoint } from "../../src/canvas/editor/doc_ops_nodes.js";
import { selectionBounds } from "../../src/canvas/editor/editor_export_bounds.js";

const document = (nodes) => ({ id: "probe", width: 1e7, height: 1e7, nodes });

describe("extreme zoom precision", () => {
  it.each([0.01, 1, 100])("round-trips screen and world coordinates at %sx", (zoom) => {
    for (const pan of [0, -1_000_000]) {
      for (const world of [{ x: 100, y: 100 }, { x: 1234.5, y: 678.9 }, { x: 5_000_000, y: 5_000_000 }]) {
        const camera = { panX: pan, panY: pan, zoom };
        const screen = worldToScreen(world.x, world.y, camera);
        const back = screenToWorld(screen.x, screen.y, camera);
        expect(Math.hypot(back.x - world.x, back.y - world.y), `${zoom}x pan ${pan} at ${world.x},${world.y}`).toBeLessThan(1e-6);
      }
    }
  });

  it.each([0.01, 1, 100])("hits a layer by world point at %sx", (zoom) => {
    const world = { x: 1234.5, y: 678.9 };
    const layer = { id: "layer", kind: "rect", x: world.x - 50, y: world.y - 25, width: 100, height: 50 };
    const camera = { panX: -1_000_000, panY: -1_000_000, zoom };
    const screen = worldToScreen(world.x, world.y, camera);
    const point = screenToWorld(screen.x, screen.y, camera);
    expect(nodeAtPoint(document([layer]), point, {})?.id).toBe("layer");
  });

  it("keeps selection bounds exact for large coordinates", () => {
    const layer = { id: "layer", kind: "rect", x: 5_000_000, y: 5_000_000, width: 100, height: 50 };
    expect(selectionBounds([layer])).toMatchObject({ x: 5_000_000, y: 5_000_000, width: 100, height: 50 });
  });
});

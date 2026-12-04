import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import EditorModel3dOrbitOverlay, {
  applyOrbitDragDelta,
  applyOrbitZoomDelta,
} from "../../src/canvas/components/editor_model3d_orbit_overlay.jsx";
import EditorContextualTaskBar from "../../src/canvas/components/editor_contextual_taskbar.jsx";
import { exportModel3dNodeGlb } from "../../src/canvas/editor/model3d_export.js";

describe("3D model in-canvas orbit & export experience", () => {
  it("computes smooth 360° azimuth wrapping and clamped elevation on orbit drag", () => {
    const rotated = applyOrbitDragDelta({ azimuth: 32, elevation: 18, distance: 2.7, fov: 40 }, 100, -40);
    expect(rotated.azimuth).toBe(97);
    expect(rotated.elevation).toBe(-8);

    const wrapped = applyOrbitDragDelta({ azimuth: 170, elevation: 80, distance: 2.7, fov: 40 }, 40, 60);
    expect(wrapped.azimuth).toBeGreaterThanOrEqual(-180);
    expect(wrapped.azimuth).toBeLessThanOrEqual(180);
    expect(wrapped.elevation).toBe(85);
  });

  it("clamps camera distance during wheel zoom", () => {
    const zoomedIn = applyOrbitZoomDelta({ distance: 1.5 }, -5000);
    expect(zoomedIn.distance).toBe(1.2);
    const zoomedOut = applyOrbitZoomDelta({ distance: 6 }, 5000);
    expect(zoomedOut.distance).toBe(8);
  });

  it("renders the on-canvas 3D orbit handle over a selected model3d layer", () => {
    const modelNode = {
      id: "m1",
      kind: "model3d",
      x: 100,
      y: 80,
      width: 320,
      height: 320,
      model: { camera: { azimuth: 32, elevation: 18, distance: 2.7, fov: 40 } },
    };
    const html = renderToStaticMarkup(
      <EditorModel3dOrbitOverlay
        node={modelNode}
        viewport={{ zoom: 1, panX: 0, panY: 0 }}
        engine={{ updateNode: vi.fn(), commit: vi.fn() }}
      />,
    );
    expect(html).toContain('data-testid="model3d-orbit-overlay"');
    expect(html).toContain('data-testid="model3d-orbit-handle"');

    const nonModelHtml = renderToStaticMarkup(
      <EditorModel3dOrbitOverlay
        node={{ id: "r1", kind: "rect", x: 0, y: 0, width: 100, height: 100 }}
        viewport={{ zoom: 1, panX: 0, panY: 0 }}
        engine={{}}
      />,
    );
    expect(nonModelHtml).toBe("");
  });

  it("shows dedicated Rotate 3D and Export GLB actions in the contextual taskbar for model3d layers", () => {
    const modelNode = {
      id: "m2",
      kind: "model3d",
      name: "chair-3d",
      assetId: "model3d-test",
      x: 50,
      y: 50,
      width: 300,
      height: 300,
    };
    const html = renderToStaticMarkup(
      <EditorContextualTaskBar
        engine={{ getSelected: () => modelNode, getSelectedIds: () => [modelNode.id] }}
        selected={modelNode}
        selectedIds={[modelNode.id]}
        docked
      />,
    );
    expect(html).toContain('data-testid="editor-taskbar-model3d-actions"');
    expect(html).toContain('data-testid="editor-taskbar-rotate-3d"');
    expect(html).toContain('data-testid="editor-taskbar-export-glb"');
    expect(html).not.toContain('data-testid="editor-taskbar-fill"');
  });

  it("rejects invalid nodes in exportModel3dNodeGlb", async () => {
    const res = await exportModel3dNodeGlb({ id: "img-1", kind: "image" });
    expect(res).toEqual({ ok: false, code: "hy3d.error.invalidInput" });
  });
});

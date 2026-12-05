if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();

import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en" }),
}));

import { snapshotModel3dNodeToImage } from "../../src/canvas/editor/model3d_export.js";
import EditorContextualTaskbar from "../../src/canvas/components/editor_contextual_taskbar.jsx";

describe("Phase 2 & 3: 3D snapshot & video contextual taskbar", () => {
  it("captures the current 3D angle and inserts an image layer beside the model3d node", async () => {
    const insertedNode = { id: "img-snap-1", kind: "image" };
    const engine = {
      exportSelectionPngAsync: vi.fn(async () => "data:image/png;base64,AAA"),
      prepareImageInsertion: vi.fn(async (url) => ({ url })),
      insertPreparedImages: vi.fn(() => [insertedNode]),
    };
    const modelNode = {
      id: "m3d-1",
      kind: "model3d",
      name: "Sneaker.glb",
      x: 100,
      y: 200,
      width: 320,
      height: 240,
    };

    const res = await snapshotModel3dNodeToImage(engine, modelNode);
    expect(res).toEqual({ ok: true, node: insertedNode });
    expect(engine.exportSelectionPngAsync).toHaveBeenCalledWith(["m3d-1"], {
      transparent: true,
      scale: 2,
    });
    expect(engine.insertPreparedImages).toHaveBeenCalledWith([
      expect.objectContaining({
        x: 452,
        y: 200,
        width: 320,
        height: 240,
        name: "Sneaker Snapshot",
      }),
    ]);
  });

  it("renders rotate-3d, snapshot-3d, and export-glb for model3d nodes", () => {
    const node = { id: "m3d-1", kind: "model3d", x: 0, y: 0, width: 300, height: 300 };
    const html = renderToStaticMarkup(
      <EditorContextualTaskbar
        engine={{ getSelected: () => node, getSelectedIds: () => [node.id] }}
        selected={node}
        selectedIds={[node.id]}
        docked
      />,
    );
    expect(html).toContain('data-testid="editor-taskbar-model3d-actions"');
    expect(html).toContain('data-testid="editor-taskbar-rotate-3d"');
    expect(html).toContain('data-testid="editor-taskbar-snapshot-3d"');
    expect(html).toContain('data-testid="editor-taskbar-export-glb"');
  });

  it("renders mute-video and video-to-video for video nodes", () => {
    const node = {
      id: "vid-1",
      kind: "video",
      x: 0,
      y: 0,
      width: 320,
      height: 180,
      media: { muted: false },
    };
    const html = renderToStaticMarkup(
      <EditorContextualTaskbar
        engine={{ getSelected: () => node, getSelectedIds: () => [node.id] }}
        selected={node}
        selectedIds={[node.id]}
        docked
      />,
    );
    expect(html).toContain('data-testid="editor-taskbar-video-actions"');
    expect(html).toContain('data-testid="editor-taskbar-mute-video"');
    expect(html).toContain('data-testid="editor-taskbar-video-to-video"');
  });

  it("groups image-to-3d and image-to-video together inside their own divider section with purple AI icons", () => {
    const node = { id: "img-1", kind: "image", x: 0, y: 0, width: 320, height: 240 };
    const html = renderToStaticMarkup(
      <EditorContextualTaskbar
        engine={{ getSelected: () => node, getSelectedIds: () => [node.id] }}
        selected={node}
        selectedIds={[node.id]}
        onImageTo3d={() => {}}
        onVectorize={() => {}}
        docked
      />,
    );
    expect(html).toContain('data-testid="editor-taskbar-image-actions"');
    const vectorizeIdx = html.indexOf('data-testid="editor-taskbar-ai-vectorize"');
    const to3dIdx = html.indexOf('data-testid="editor-taskbar-ai-image-to-3d"');
    const toVideoIdx = html.indexOf('data-testid="editor-taskbar-image-to-video"');
    const moreIdx = html.indexOf('data-testid="editor-taskbar-more"');

    expect(vectorizeIdx).toBeGreaterThan(-1);
    expect(to3dIdx).toBeGreaterThan(vectorizeIdx);
    expect(toVideoIdx).toBeGreaterThan(to3dIdx);
    expect(moreIdx).toBeGreaterThan(toVideoIdx);

    // Separate divider before the 3D+Video group and after it before More.
    expect(html.slice(vectorizeIdx, to3dIdx)).toContain("w-[1px]");
    expect(html.slice(toVideoIdx, moreIdx)).toContain("w-[1px]");
    expect(html.slice(to3dIdx, toVideoIdx)).not.toContain("w-[1px]");

    // Both icons use AI purple accent.
    expect(html.slice(to3dIdx, toVideoIdx)).toContain("text-accent-purple");
    expect(html.slice(toVideoIdx, moreIdx)).toContain("text-accent-purple");
  });
});

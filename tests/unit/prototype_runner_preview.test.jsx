import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import PrototypeRunner, { frameDisplayScale } from "../../src/canvas/components/editor_properties/prototype_runner.jsx";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key }),
}));

const doc = {
  width: 320,
  height: 200,
  nodes: [
    { id: "frame", kind: "group", isFrame: true, x: 0, y: 0, width: 320, height: 200, fill: "#000000", visible: true },
    { id: "rect", kind: "rect", parentId: "frame", x: 10, y: 10, width: 80, height: 40, fill: "#ff0000", visible: true },
    { id: "clip", kind: "video", parentId: "frame", x: 10, y: 60, width: 160, height: 90, src: "https://example.com/clip.mp4", visible: true },
  ],
};
const engine = {
  getNodeBitmap: () => null,
  exportSelectionPng: () => null,
};

describe("frame preview", () => {
  it("isolates a self-contained interactive page in a single viewport", () => {
    const frame = { ...doc.nodes[0], width: 1440, height: 2496, previewHtml: "<main>Test content</main>" };
    const html = renderToStaticMarkup(
      <PrototypeRunner doc={{ ...doc, nodes: [frame] }} engine={engine}
        startFrameId="frame" inline onClose={() => {}} />,
    );
    expect(html).toContain("Test content");
    expect(html).toContain('sandbox="allow-scripts"');
    expect(html).not.toContain("allow-same-origin");
    expect(html).toContain("default-src");
    expect(html).not.toContain("no-scrollbar");
  });
  it("uses a scrollbar-free viewport for a long desktop page", () => {
    const frame = { ...doc.nodes[0], width: 1440, height: 2496 };
    const html = renderToStaticMarkup(
      <PrototypeRunner doc={{ ...doc, nodes: [frame, doc.nodes[1]] }} engine={engine}
        startFrameId="frame" inline onClose={() => {}} />,
    );
    expect(html).toContain("no-scrollbar");
    expect(html).toContain("overflow-y-auto");
  });

  it("keeps the page resolver when a frame needs raster fallback", () => {
    const resolveCanvas = vi.fn();
    const exportSelectionPng = vi.fn((_ids, options) => {
      if (options.resolveCanvas !== resolveCanvas) throw new Error("EXPORT_COMPONENT_SOURCE_MISSING");
      return "data:image/png;base64,AAAA";
    });
    const image = { ...doc.nodes[1], kind: "image", imageId: "undecoded" };
    const html = renderToStaticMarkup(
      <PrototypeRunner doc={{ ...doc, nodes: [doc.nodes[0], image] }} engine={{ exportSelectionPng }}
        resolveCanvas={resolveCanvas} startFrameId="frame" inline onClose={() => {}} />,
    );
    expect(html).toContain("data:image/png;base64,AAAA");
  });

  it("keeps preview controls available when a component source is gone", () => {
    const missing = { ...doc.nodes[1], kind: "canvasInstance", sourceCanvasId: "missing" };
    const exportSelectionPng = vi.fn(() => { throw new Error("EXPORT_COMPONENT_SOURCE_MISSING"); });
    const html = renderToStaticMarkup(
      <PrototypeRunner doc={{ ...doc, nodes: [doc.nodes[0], missing] }} engine={{ exportSelectionPng }}
        resolveCanvas={() => null} startFrameId="frame" inline onClose={() => {}} />,
    );
    expect(exportSelectionPng).toHaveBeenCalled();
    expect(html).toContain('data-testid="frame-preview"');
  });

  it("grows small frames to fit instead of capping at 100%", () => {
    expect(frameDisplayScale({ width: 100, height: 100 }, { width: 1280, height: 800 })).toBeGreaterThan(1);
    expect(frameDisplayScale({ width: 4000, height: 4000 }, { width: 1280, height: 800 })).toBeLessThan(1);
  });

  it("renders inline with a solid surface and a live HTML frame", () => {
    const html = renderToStaticMarkup(
      <PrototypeRunner doc={doc} engine={engine} startFrameId="frame" inline onClose={() => {}} />,
    );
    expect(html).toContain('data-testid="frame-preview"');
    expect(html).toContain("absolute inset-0");
    expect(html).not.toContain("backdrop-blur");
    expect(html).not.toContain("bg-black/90");
    expect(html).toContain("<iframe");
    expect(html).toContain('allow="autoplay"');
    expect(html).toContain("autoplay");
  });
});

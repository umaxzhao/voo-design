import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "zh" }),
}));

vi.mock("../../src/canvas/components/editor_hooks/use_mobile_quickbar_portal.js", () => ({
  useMobileQuickbarPortal: () => null,
}));

vi.mock("../../src/canvas/components/editor_hooks/use_unlimited_svg_command.js", () => ({
  useUnlimitedSvgCommand: () => ({ run: vi.fn(), running: false }),
}));

import { isFrameSelectionBoundary, isSectionNode } from "../../src/canvas/editor/frame-selection-unit.js";
import { supportsColour } from "../../src/canvas/editor/scene_model_serialization.js";
import { resolvePanelForContext } from "../../src/canvas/components/editor_properties/resolve_panel_context.js";
import { visibleCanvasFrameLabels } from "../../src/canvas/editor/frame-canvas-labels.js";
import { adoptEnclosedSiblingsIntoFrame, reparentMovedRoots } from "../../src/canvas/editor/reparent-moved-roots.js";
import EditorContextualTaskBar from "../../src/canvas/components/editor_contextual_taskbar.jsx";

describe("Figma-style Section container & multi-Frame AI taskbar", () => {
  it("recognizes Section nodes as selection boundaries and keeps child Frame canvas labels visible", () => {
    const section = { id: "sec-1", kind: "group", isSection: true, containerType: "section", x: 0, y: 0, width: 900, height: 500 };
    const frameA = { id: "f-1", kind: "group", isFrame: true, parentId: "sec-1", x: 40, y: 60, width: 320, height: 240 };
    const nestedFrame = { id: "f-nested", kind: "group", isFrame: true, parentId: "f-1", x: 60, y: 80, width: 100, height: 100 };

    expect(isSectionNode(section)).toBe(true);
    expect(isFrameSelectionBoundary(section)).toBe(true);
    expect(supportsColour(section)).toBe(true);
    const panel = resolvePanelForContext({ selection: [section] });
    expect(panel.sections).toContain("fill");
    expect(panel.sections).toContain("stroke");
    expect(isSectionNode(frameA)).toBe(false);

    const labels = visibleCanvasFrameLabels({ isCanvasRoot: true, nodes: [section, frameA, nestedFrame] });
    expect(labels.map((n) => n.id)).toEqual(["sec-1", "f-1"]);
  });

  it("adopts enclosed Frames when drawing a Section and lets top-level Frames reparent into Sections", () => {
    const doc = {
      isCanvasRoot: true,
      nodes: [
        { id: "f-1", kind: "group", isFrame: true, x: 50, y: 50, width: 200, height: 200 },
        { id: "f-2", kind: "group", isFrame: true, x: 300, y: 50, width: 200, height: 200 },
        { id: "sec-1", kind: "group", isSection: true, containerType: "section", x: 0, y: 0, width: 600, height: 400 },
      ],
    };

    const adopted = adoptEnclosedSiblingsIntoFrame(doc, "sec-1");
    expect(adopted.nodes.find((n) => n.id === "f-1")?.parentId).toBe("sec-1");
    expect(adopted.nodes.find((n) => n.id === "f-2")?.parentId).toBe("sec-1");

    const clipped = {
      isCanvasRoot: true,
      nodes: [
        { id: "edge", kind: "image", x: 560, y: 40, width: 200, height: 120 },
        { id: "clear", kind: "image", x: 900, y: 40, width: 80, height: 80 },
        { id: "sec-2", kind: "group", isSection: true, containerType: "section", x: 0, y: 0, width: 600, height: 400 },
      ],
    };
    const clippedAdopted = adoptEnclosedSiblingsIntoFrame(clipped, "sec-2");
    expect(clippedAdopted.nodes.find((n) => n.id === "edge")?.parentId).toBe("sec-2");
    expect(clippedAdopted.nodes.find((n) => n.id === "clear")?.parentId).toBeUndefined();

    const dragDoc = {
      isCanvasRoot: true,
      nodes: [
        { id: "sec-1", kind: "group", isSection: true, containerType: "section", x: 0, y: 0, width: 600, height: 400 },
        { id: "f-3", kind: "group", isFrame: true, x: 100, y: 100, width: 160, height: 120 },
      ],
    };
    const reparented = reparentMovedRoots(dragDoc, [{ id: "f-3" }]);
    expect(reparented.nodes.find((n) => n.id === "f-3")?.parentId).toBe("sec-1");
  });

  it("renders Image, Video, HTML, and 3D AI generation actions when a Section or multiple Frames are selected", () => {
    const sectionHtml = renderToStaticMarkup(
      <EditorContextualTaskBar
        selected={{ id: "sec-1", kind: "group", isSection: true, containerType: "section", name: "Section 1" }}
      />,
    );
    expect(sectionHtml).toContain('data-testid="editor-taskbar-section-actions"');
    expect(sectionHtml).toContain('data-testid="editor-taskbar-ai-gen-image"');
    expect(sectionHtml).toContain('data-testid="editor-taskbar-ai-gen-video"');
    expect(sectionHtml).toContain('data-testid="editor-taskbar-ai-gen-html"');
    expect(sectionHtml).toContain('data-testid="editor-taskbar-ai-gen-3d"');

    const multiHtml = renderToStaticMarkup(
      <EditorContextualTaskBar
        selected={{ id: "f-1", kind: "group", isFrame: true, name: "Shot 1" }}
        selectedIds={["f-1", "f-2"]}
      />,
    );
    expect(multiHtml).toContain('data-testid="editor-taskbar-multi-actions"');
    expect(multiHtml).toContain('data-testid="editor-taskbar-ai-gen-image"');
    expect(multiHtml).toContain('data-testid="editor-taskbar-ai-gen-video"');
    expect(multiHtml).toContain('data-testid="editor-taskbar-ai-gen-html"');
    expect(multiHtml).toContain('data-testid="editor-taskbar-ai-gen-3d"');
  });
});

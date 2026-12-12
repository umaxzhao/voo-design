import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import EditorPage from "../../src/canvas/components/editor_page.jsx";
import CanvasInstanceContent from "../../src/canvas/components/editor_canvas_instance_content.jsx";
import EditorPageFrameLabels from "../../src/canvas/components/editor_page_frame_labels.jsx";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: key => key, locale: "en", toggleLocale: () => {} }),
}));

function pageCallbacks() {
  return Object.fromEntries([
    "onFocus", "onEngine", "onBeforeDispose", "onChange",
    "onGeneratedOutput", "onVisibility",
  ].map(name => [name, vi.fn()]));
}

describe("EditorPage markup contracts", () => {
  it.each(["center", "right", "left"])("preserves %s text alignment inside a scaled button instance", align => {
    const sourceDoc = { width: 180, height: 60, nodes: [{
      id: "label", kind: "text", text: "探索结构    ↓", align,
      x: 0, y: 17, width: 180, height: 27, fontSize: 20, fontWeight: 600, letterSpacing: 1,
    }] };
    const html = renderToStaticMarkup(<CanvasInstanceContent sourceDoc={sourceDoc}
      width={90} height={30} resolveCanvas={vi.fn()} visited={new Set()} depth={0} />);
    expect(html).toContain(`text-align:${align}`);
    expect(html).toContain("font-weight:600");
    expect(html).toContain("letter-spacing:1px");
  });

  it("shows one solid purple mark for a master, including legacy component sheets", () => {
    for (const props of [{ name: "◇  Components" }, { name: "Components", isComponentSet: true }]) {
      const html = renderToStaticMarkup(<EditorPageFrameLabels page={{
        doc: { isCanvasRoot: true, nodes: [{ id: "master", isFrame: true, ...props,
          x: 0, y: 0, width: 300, height: 200 }] },
        viewport: { zoom: 1, panX: 0, panY: 0 },
        canvasFrameLabelRefs: { current: new Map() }, t: key => key,
      }} />);
      expect(html).toContain('fill="currentColor"');
      expect(html).toContain("text-[#e5b2ff]");
      expect(html).not.toContain("◇");
      expect(html).not.toContain("editor-canvas-frame-icon");
    }
  });

  it("renders a clickable canvas Frame label for top-level frames", () => {
    const selectExactly = vi.fn();
    const html = renderToStaticMarkup(
      <EditorPageFrameLabels
        page={{
          doc: {
            isCanvasRoot: true,
            nodes: [{ id: "frame_1", name: "Hero", isFrame: true, x: 10, y: 30, width: 200, height: 100 }],
          },
          viewport: { zoom: 1, panX: 0, panY: 0 },
          canvasFrameLabelRefs: { current: new Map() },
          engine: { selectExactly },
          t: (key) => key,
        }}
      />,
    );
    expect(html).toContain("pointer-events-auto");
    expect(html).toContain("Hero");
  });

  it("M3.1: omits per-artboard DOM canvases in free mode", () => {
    const callbacks = pageCallbacks();
    const artboardIds = ["artboard_1", "artboard_2", "artboard_3"];
    const htmlOutputs = artboardIds.map((id, index) => renderToStaticMarkup(
      <EditorPage
        nodeId={id}
        title={`Artboard ${index + 1}`}
        index={index}
        focused={index === 0}
        active
        mode="free"
        rect={{ x: index * 1200, y: 0, width: 1024, height: 768 }}
        sharedZoom={1}
        {...callbacks}
      />,
    ));
    htmlOutputs.forEach(html => {
      expect(html).not.toContain('data-testid="editor-2d-canvas"');
      expect(html).not.toContain('data-testid="skia-canvas"');
    });
    // SSR checks markup only. Lifecycle callbacks are exercised by the browser suite.
    Object.values(callbacks).forEach(callback => expect(callback).not.toHaveBeenCalled());
  });

  it("M3.2: retains the full-mode DOM canvas fallback", () => {
    const callbacks = pageCallbacks();
    const html = renderToStaticMarkup(
      <EditorPage
        nodeId="single_page_1"
        title="Page 1"
        index={0}
        focused
        active
        mode="full"
        {...callbacks}
      />,
    );
    expect(html).toContain('data-testid="editor-2d-canvas"');
    Object.values(callbacks).forEach(callback => expect(callback).not.toHaveBeenCalled());
  });

  it("M3.3: declares the unified workspace canvas in image_editor JSX", () => {
    // Importing the entire editor to check typeof verified no canvas behavior
    // and made a structural check depend on the first module transform time.
    const source = readFileSync(
      new URL("../../src/canvas/components/image_editor.jsx", import.meta.url),
      "utf8",
    );
    expect(source).toMatch(/<canvas\b[^>]*data-testid="workspace-skia-canvas"/);
  });
});

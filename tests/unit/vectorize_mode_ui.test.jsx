import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import {
  EditorAiMenuSection,
  VectorizeModeToggle,
} from "../../src/canvas/components/editor_ai_taskbar_buttons.jsx";
import EditorContextualTaskbar, { VectorizeMenuItemRow } from "../../src/canvas/components/editor_contextual_taskbar.jsx";
import { runVectorizeImageCommand, vectorizeRequestForMode } from "../../src/canvas/components/editor_hooks/use_vectorize_image_command.js";
import { LINE_TRACE_DEFAULTS } from "../../src/canvas/agent/image_centerline_trace.js";
import {
  VECTORIZE_DETAIL_DEFAULT,
  VECTORIZE_DETAIL_SETTING,
  VECTORIZE_MODE_SETTING,
  VECTORIZE_THRESHOLD_DEFAULT,
  VECTORIZE_THRESHOLD_SETTING,
  normalizeVectorizeDetail,
  normalizeVectorizeMode,
  normalizeVectorizeThreshold,
  updateEditorSetting,
} from "../../src/canvas/use_editor_setting.js";
import { getSetting } from "../../src/shared/settings.js";

const FILL_PRESSED = /data-testid="vectorize-mode-fill"[^>]*aria-pressed="true"/;
const LINE_PRESSED = /data-testid="vectorize-mode-line"[^>]*aria-pressed="true"/;

function resetVectorizeSettings() {
  updateEditorSetting(VECTORIZE_MODE_SETTING, "fill");
  updateEditorSetting(VECTORIZE_THRESHOLD_SETTING, VECTORIZE_THRESHOLD_DEFAULT);
  updateEditorSetting(VECTORIZE_DETAIL_SETTING, VECTORIZE_DETAIL_DEFAULT);
}

beforeEach(resetVectorizeSettings);
afterEach(resetVectorizeSettings);

describe("Vectorize fill/line choice", () => {
  it("defaults to fill and renders the choice beside the Vectorize action", () => {
    const html = renderToStaticMarkup(
      <EditorAiMenuSection onVectorize={() => {}} onDone={() => {}} />,
    );
    expect(html).toContain('data-testid="more-vectorize"');
    expect(html).toContain('data-testid="vectorize-mode"');
    expect(html).toMatch(FILL_PRESSED);
    expect(html).not.toMatch(LINE_PRESSED);
  });

  it("pins the line-mode defaults shared with the tracer", () => {
    expect(LINE_TRACE_DEFAULTS).toEqual({
      threshold: VECTORIZE_THRESHOLD_DEFAULT,
      detail: VECTORIZE_DETAIL_DEFAULT,
    });
    expect(normalizeVectorizeThreshold(undefined)).toBe(192);
    expect(normalizeVectorizeThreshold(999)).toBe(255);
    expect(normalizeVectorizeThreshold(-4)).toBe(0);
    expect(normalizeVectorizeDetail(undefined)).toBe(6);
    expect(normalizeVectorizeDetail(0)).toBe(1);
    expect(normalizeVectorizeDetail(99)).toBe(10);
  });

  it("shows the advanced line controls only in line mode", () => {
    let html = renderToStaticMarkup(
      <EditorAiMenuSection onVectorize={() => {}} onDone={() => {}} />,
    );
    expect(html).not.toContain('data-testid="vectorize-advanced"');
    updateEditorSetting(VECTORIZE_MODE_SETTING, "line");
    html = renderToStaticMarkup(<EditorAiMenuSection onVectorize={() => {}} onDone={() => {}} />);
    expect(html).toContain('data-testid="vectorize-advanced"');
    expect(html).toMatch(/data-testid="vectorize-threshold-range"[^>]*value="192"/);
    expect(html).toMatch(/data-testid="vectorize-detail-range"[^>]*value="6"/);
    // Reset is a no-op at the defaults, so it starts disabled.
    expect(html).toMatch(/data-testid="vectorize-advanced-reset"[^>]*disabled=""/);
  });

  it("shows a non-blocking hint when the source and mode disagree", () => {
    updateEditorSetting(VECTORIZE_MODE_SETTING, "line");
    let html = renderToStaticMarkup(
      <EditorAiMenuSection onVectorize={() => {}} onDone={() => {}} sourceKind="photo" />,
    );
    expect(html).toContain('data-testid="vectorize-mode-hint"');
    expect(html).toContain("editor.vectorize.hintUseFill");
    // A hint must never take the action away.
    expect(html).not.toMatch(/data-testid="more-vectorize"[^>]*disabled=""/);
    html = renderToStaticMarkup(
      <EditorAiMenuSection onVectorize={() => {}} onDone={() => {}} sourceKind="line-art" />,
    );
    expect(html).not.toContain('data-testid="vectorize-mode-hint"');

    updateEditorSetting(VECTORIZE_MODE_SETTING, "fill");
    html = renderToStaticMarkup(
      <EditorAiMenuSection onVectorize={() => {}} onDone={() => {}} sourceKind="line-art" />,
    );
    expect(html).toContain('data-testid="vectorize-mode-hint"');
    expect(html).toContain("editor.vectorize.hintUseLine");
    expect(html).not.toMatch(/data-testid="more-vectorize"[^>]*disabled=""/);
    html = renderToStaticMarkup(
      <EditorAiMenuSection onVectorize={() => {}} onDone={() => {}} sourceKind="photo" />,
    );
    expect(html).not.toContain('data-testid="vectorize-mode-hint"');
  });

  it("shows the hint under the taskbar row without disabling the action", () => {
    const props = {
      item: { id: "ai-vectorize", label: "Vectorize", icon: <span /> },
      onSelect: () => {},
      mode: "line",
      onModeChange: () => {},
      threshold: VECTORIZE_THRESHOLD_DEFAULT,
      detail: VECTORIZE_DETAIL_DEFAULT,
      onThresholdChange: () => {},
      onDetailChange: () => {},
      disabled: false,
    };
    let html = renderToStaticMarkup(<VectorizeMenuItemRow {...props} hint="Looks photo-like." />);
    expect(html).toContain('data-testid="editor-taskbar-vectorize-hint"');
    expect(html).toContain("Looks photo-like.");
    expect(html).not.toMatch(/data-testid="editor-taskbar-ai-vectorize"[^>]*disabled=""/);
    html = renderToStaticMarkup(<VectorizeMenuItemRow {...props} />);
    expect(html).not.toContain('data-testid="editor-taskbar-vectorize-hint"');
  });

  it("persists threshold and detail like the mode", () => {
    updateEditorSetting(VECTORIZE_MODE_SETTING, "line");
    updateEditorSetting(VECTORIZE_THRESHOLD_SETTING, 220);
    updateEditorSetting(VECTORIZE_DETAIL_SETTING, 9);
    expect(getSetting(VECTORIZE_THRESHOLD_SETTING)).toBe(220);
    expect(getSetting(VECTORIZE_DETAIL_SETTING)).toBe(9);
    const html = renderToStaticMarkup(
      <EditorAiMenuSection onVectorize={() => {}} onDone={() => {}} />,
    );
    expect(html).toMatch(/data-testid="vectorize-threshold-range"[^>]*value="220"/);
    expect(html).toMatch(/data-testid="vectorize-detail-range"[^>]*value="9"/);
    expect(html).not.toMatch(/data-testid="vectorize-advanced-reset"[^>]*disabled=""/);
  });

  it("remembers the last choice through editor settings", () => {
    expect(normalizeVectorizeMode(undefined)).toBe("fill");
    expect(normalizeVectorizeMode("bogus")).toBe("fill");
    updateEditorSetting(VECTORIZE_MODE_SETTING, "line");
    expect(getSetting(VECTORIZE_MODE_SETTING)).toBe("line");
    const html = renderToStaticMarkup(
      <EditorAiMenuSection onVectorize={() => {}} onDone={() => {}} />,
    );
    expect(html).toMatch(LINE_PRESSED);
    expect(html).not.toMatch(FILL_PRESSED);
  });

  it("disables the action and the choice when no raster image is selected", () => {
    const html = renderToStaticMarkup(
      <EditorAiMenuSection onVectorize={() => {}} onDone={() => {}} vectorizeDisabled />,
    );
    expect(html).toMatch(/data-testid="more-vectorize"[^>]*disabled/);
    expect(html).toMatch(/data-testid="vectorize-mode-fill"[^>]*disabled/);
    expect(html).toMatch(/data-testid="vectorize-mode-line"[^>]*disabled/);
  });

  it("renders a disabled choice while vectorization is running", () => {
    const html = renderToStaticMarkup(<VectorizeModeToggle mode="line" disabled />);
    expect(html).toMatch(LINE_PRESSED);
    expect(html).toMatch(/data-testid="vectorize-mode-fill"[^>]*disabled/);
    expect(html).toMatch(/data-testid="vectorize-mode-line"[^>]*disabled/);
  });

  it("maps the choice onto vectorize_image arguments", () => {
    expect(vectorizeRequestForMode("img-1", "line")).toEqual({
      layerId: "img-1",
      method: "local",
      mode: "line",
    });
    expect(vectorizeRequestForMode("img-1", "line", { threshold: 200, detail: 8 })).toEqual({
      layerId: "img-1",
      method: "local",
      mode: "line",
      threshold: 200,
      detail: 8,
    });
    expect(vectorizeRequestForMode("img-1", "fill")).toEqual({
      layerId: "img-1",
      method: "rustorizer",
    });
    expect(vectorizeRequestForMode("img-1")).toEqual({
      layerId: "img-1",
      method: "rustorizer",
    });
  });

  it("forwards the chosen mode to the vectorize_image call", async () => {
    const vectorizeImage = vi.fn(async () => {});
    const editor = {};
    await runVectorizeImageCommand({ vectorizeImage, layerId: "img-1", mode: "line", editor });
    expect(vectorizeImage).toHaveBeenLastCalledWith(
      { layerId: "img-1", method: "local", mode: "line" },
      { editor, signal: undefined, onProgress: undefined },
    );
    await runVectorizeImageCommand({
      vectorizeImage,
      layerId: "img-1",
      mode: "line",
      options: { threshold: 200, detail: 8 },
      editor,
    });
    expect(vectorizeImage).toHaveBeenLastCalledWith(
      { layerId: "img-1", method: "local", mode: "line", threshold: 200, detail: 8 },
      { editor, signal: undefined, onProgress: undefined },
    );
    await runVectorizeImageCommand({ vectorizeImage, layerId: "img-1", editor });
    expect(vectorizeImage).toHaveBeenLastCalledWith(
      { layerId: "img-1", method: "rustorizer" },
      { editor, signal: undefined, onProgress: undefined },
    );
  });

  it("shows the choice in the contextual More menu for an image selection", () => {
    const node = { id: "img-1", kind: "image", x: 0, y: 0, width: 320, height: 240 };
    const html = renderToStaticMarkup(
      <EditorContextualTaskbar
        engine={{ getSelected: () => node, getSelectedIds: () => [node.id] }}
        selected={node}
        selectedIds={[node.id]}
        onVectorize={() => {}}
        initialMoreOpen
        docked
      />,
    );
    expect(html).toContain('data-testid="editor-taskbar-ai-vectorize"');
    expect(html).toContain('data-testid="editor-taskbar-vectorize-row"');
    expect(html).toMatch(FILL_PRESSED);
    expect(html).toContain('data-testid="vectorize-mode-line"');
  });

  it("offers batch vectorize when several image layers are selected", () => {
    const first = { id: "img-1", kind: "image", x: 0, y: 0, width: 320, height: 240 };
    const second = { id: "img-2", kind: "image", x: 340, y: 0, width: 320, height: 240 };
    const byId = { "img-1": first, "img-2": second };
    const html = renderToStaticMarkup(
      <EditorContextualTaskbar
        engine={{
          getSelected: () => first,
          getSelectedIds: () => ["img-1", "img-2"],
          getNode: (id) => byId[id],
        }}
        selected={first}
        selectedIds={["img-1", "img-2"]}
        onVectorize={() => {}}
        docked
      />,
    );
    expect(html).toContain('data-testid="editor-taskbar-ai-vectorize"');
    expect(html).toContain('data-testid="vectorize-mode"');
  });

  it("does not offer batch vectorize when the multi-selection is not all images", () => {
    const image = { id: "img-1", kind: "image", x: 0, y: 0, width: 320, height: 240 };
    const text = { id: "text-1", kind: "text", x: 340, y: 0, width: 120, height: 40, text: "Hi" };
    const byId = { "img-1": image, "text-1": text };
    const html = renderToStaticMarkup(
      <EditorContextualTaskbar
        engine={{
          getSelected: () => image,
          getSelectedIds: () => ["img-1", "text-1"],
          getNode: (id) => byId[id],
        }}
        selected={image}
        selectedIds={["img-1", "text-1"]}
        onVectorize={() => {}}
        docked
      />,
    );
    expect(html).not.toContain('data-testid="editor-taskbar-ai-vectorize"');
  });

  it("shows batch progress while vectorizing", () => {
    const node = { id: "img-1", kind: "image", x: 0, y: 0, width: 320, height: 240 };
    const html = renderToStaticMarkup(
      <EditorContextualTaskbar
        engine={{ getSelected: () => node, getSelectedIds: () => [node.id] }}
        selected={node}
        selectedIds={[node.id]}
        onVectorize={() => {}}
        vectorizeBusy
        vectorizeProgress={{ index: 1, total: 3, layerId: "img-1" }}
        initialMoreOpen
        docked
      />,
    );
    expect(html).toContain("2/3");
  });

  it("keeps the Vectorize action out of a text selection's AI menu", () => {
    const node = { id: "text-1", kind: "text", x: 0, y: 0, width: 320, height: 80, text: "Hi" };
    const html = renderToStaticMarkup(
      <EditorContextualTaskbar
        engine={{ getSelected: () => node, getSelectedIds: () => [node.id] }}
        selected={node}
        selectedIds={[node.id]}
        onVectorize={() => {}}
        initialMoreOpen
        docked
      />,
    );
    expect(html).not.toContain('data-testid="editor-taskbar-ai-vectorize"');
    expect(html).not.toContain('data-testid="vectorize-mode"');
  });
});

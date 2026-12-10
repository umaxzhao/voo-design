import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import {
  EditorAiMenuSection,
  VectorizeModeToggle,
} from "../../src/canvas/components/editor_ai_taskbar_buttons.jsx";
import EditorContextualTaskbar from "../../src/canvas/components/editor_contextual_taskbar.jsx";
import { runVectorizeImageCommand, vectorizeRequestForMode } from "../../src/canvas/components/editor_hooks/use_vectorize_image_command.js";
import {
  VECTORIZE_MODE_SETTING,
  normalizeVectorizeMode,
  updateEditorSetting,
} from "../../src/canvas/use_editor_setting.js";
import { getSetting } from "../../src/shared/settings.js";

const FILL_PRESSED = /data-testid="vectorize-mode-fill"[^>]*aria-pressed="true"/;
const LINE_PRESSED = /data-testid="vectorize-mode-line"[^>]*aria-pressed="true"/;

beforeEach(() => updateEditorSetting(VECTORIZE_MODE_SETTING, "fill"));
afterEach(() => updateEditorSetting(VECTORIZE_MODE_SETTING, "fill"));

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

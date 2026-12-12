import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BLEND_MODE } from "../../src/canvas/editor/scene_model_core.js";
import EditorExportDialog from "../../src/canvas/components/editor_export_dialog.jsx";

vi.mock("react-dom", () => ({ createPortal: (children) => children }));
vi.mock("../../src/canvas/components/editor_hooks/use_export_dialog_keyboard.js", () => ({
  useExportDialogKeyboard: () => {},
}));
vi.mock("../../src/canvas/use_i18n.js", () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock("../../src/canvas/platform_capabilities.js", () => ({
  CAPABILITY: {}, isCapabilitySupported: () => false,
}));

afterEach(() => vi.unstubAllGlobals());

describe("export dialog transparency default", () => {
  it.each([
    ["no blend modes", { nodes: [{ blendMode: DEFAULT_BLEND_MODE }] }, true],
    ["blend modes", { nodes: [{ blendMode: "multiply" }] }, false],
    ["no document", undefined, true],
  ])("initializes the checkbox for %s", (_, doc, transparent) => {
    vi.stubGlobal("document", { body: {} });
    const html = renderToStaticMarkup(
      <EditorExportDialog
        doc={doc} format="png" quality={1} scale={1}
        documentWidth={100} documentHeight={100}
        onFormat={() => {}} onQuality={() => {}} onScale={() => {}}
        onExport={() => {}} onClose={() => {}}
      />,
    );
    const checkbox = html.match(/<input[^>]*type="checkbox"[^>]*>/)[0];
    expect(checkbox.includes('checked=""')).toBe(transparent);
    // The format fieldset must be named, not just grouped.
    expect(html).toMatch(/<fieldset[^>]*>\s*<legend/);
  });

  it("exposes the video export progress as a progressbar", () => {
    vi.stubGlobal("document", { body: {} });
    const html = renderToStaticMarkup(
      <EditorExportDialog
        doc={{ nodes: [] }} format="mp4" quality={1} scale={1}
        documentWidth={100} documentHeight={100} busy exportProgress={0.42}
        onFormat={() => {}} onQuality={() => {}} onScale={() => {}}
        onExport={() => {}} onClose={() => {}}
      />,
    );
    expect(html).toMatch(/role="progressbar"/);
    expect(html).toMatch(/aria-valuenow="42"/);
    expect(html).toMatch(/aria-valuemax="100"/);
  });

  it("does not dim the editor to a blank window behind the export panel", () => {
    vi.stubGlobal("document", { body: {} });
    const html = renderToStaticMarkup(
      <EditorExportDialog
        doc={{ nodes: [] }} format="png" quality={1} scale={1}
        documentWidth={100} documentHeight={100}
        onFormat={() => {}} onQuality={() => {}} onScale={() => {}}
        onExport={() => {}} onClose={() => {}}
      />,
    );
    const overlay = html.match(/<div[^>]*data-testid="design-export-overlay"[^>]*>/)?.[0];
    expect(overlay).toBeTruthy();
    expect(overlay).not.toContain("bg-black");
    expect(html).toContain('data-testid="design-export-dialog"');
  });

  it.each(["voo", "pen", "fig", "psd"])("saves a complete %s document without raster or slice options", format => {
    vi.stubGlobal("document", { body: {} });
    const html = renderToStaticMarkup(
      <EditorExportDialog
        doc={{ nodes: [] }} format={format} exportName="Tempo.fig" quality={1} scale={3}
        exportRange="slices" slicesCount={2} onExportRange={() => {}}
        onFormat={() => {}} onQuality={() => {}} onScale={() => {}}
        onExport={() => {}} onClose={() => {}}
      />,
    );
    expect(html).toContain("Tempo." + format);
    expect(html).toContain("common.save");
    expect(html).toContain("editor.saveProject");
    expect(html).toContain("editor.exportPsd");
    expect(html).toContain("editor.exportFigma");
    expect(html).not.toMatch(/editor\.export(Png|Jpeg|Webp|Svg|Pdf|HtmlProject)|>MP4<|>WebM</);
    expect(html).not.toContain("editor.exportScale");
    expect(html).not.toContain("editor.exportRange");
    expect(html).not.toContain("editor.exportSlicesAction");
    expect(html).not.toContain("design-export-dimensions");
  });

  it.each(["png", "jpeg", "webp", "svg", "pdf", "mp4", "webm", "zip"])("keeps %s under Export", format => {
    vi.stubGlobal("document", { body: {} });
    const html = renderToStaticMarkup(
      <EditorExportDialog
        doc={{ nodes: [] }} format={format} exportName="Tempo.voo" quality={1} scale={1}
        documentWidth={100} documentHeight={100}
        onFormat={() => {}} onQuality={() => {}} onScale={() => {}}
        onExport={() => {}} onClose={() => {}}
      />,
    );
    expect(html).toContain("editor.exportHtmlProject");
    expect(html).toContain(">editor.export</button>");
    expect(html).not.toMatch(/editor\.saveVooFormat|Pencil \(.pen\)|editor\.export(Psd|Figma)|>common.save</);
  });

  it("offers native Figma export without raster-only range and scale controls", () => {
    vi.stubGlobal("document", { body: {} });
    const html = renderToStaticMarkup(
      <EditorExportDialog
        doc={{ nodes: [] }} format="fig" exportName="Design.voo" quality={1} scale={1}
        documentWidth={100} documentHeight={100}
        onExportRange={() => {}} onFormat={() => {}} onQuality={() => {}}
        onScale={() => {}} onExport={() => {}} onClose={() => {}}
      />,
    );
    expect(html).toContain("editor.exportFigma");
    expect(html).not.toContain('aria-label="editor.exportScale"');
    expect(html).not.toContain('aria-label="editor.exportRange"');
    expect(html).toContain("Design.fig");
  });
});

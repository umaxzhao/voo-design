import React from "react";
import EditorInstanceOverrides from "../../src/canvas/components/editor_instance_overrides.jsx";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import PropertiesExportAction from "../../src/canvas/components/editor_properties/properties_export_action.jsx";
import { CollapsibleSection, StaticSection } from "../../src/canvas/components/editor_properties/property_section.jsx";
import { StrokeSection } from "../../src/canvas/components/editor_properties/colour_stroke_section.jsx";
import {
  loadEditorPanelSectionState,
  toggleEditorPanelSectionState,
} from "../../src/canvas/components/editor_panel_preferences.js";
import { PROPERTIES_PANEL_CONTENT_CLASS } from "../../src/canvas/components/editor_properties/index.jsx";

describe("properties panel spacing and sections", () => {
  it("keeps instance text, colour and visibility in one row without repeated status labels", () => {
    const html = renderToStaticMarkup(<EditorInstanceOverrides t={key => key} instance={{}}
      onPatch={() => {}} onPreview={() => {}} onCommit={() => {}}
      sourceDoc={{ nodes: [{ id: "nav", kind: "text", name: "系列", text: "系列", fill: "#161614" }] }} />);
    expect(html).toContain('value="系列"');
    expect(html).toContain('type="color"');
    expect(html).toContain("editor-instance-override-visible");
    expect(html).not.toContain("editor.instance.fromMaster");
    expect(html).not.toContain("editor-instance-override-status");
  });
  it.each([StaticSection, CollapsibleSection])("keeps section headings on the panel surface", Section => {
    const html = renderToStaticMarkup(<Section title="Transform">Controls</Section>);
    const header = html.match(/data-inspector-section[^>]*><div class="([^"]+)"/)?.[1];
    expect(header).toBeDefined();
    expect(header).not.toMatch(/bg-neutral-|backdrop-blur/);
  });

  it("renders sections expanded by default with a keyboard-operable button", () => {
    const html = renderToStaticMarkup(
      <CollapsibleSection title="Fill">Fill controls</CollapsibleSection>,
    );
    expect(html).toContain('type="button"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("Fill controls");
  });

  it("toggles and persists a section fold through editor panel preferences", () => {
    const key = `test.${Date.now()}`;
    expect(toggleEditorPanelSectionState(key, true)).toBe(false);
    expect(loadEditorPanelSectionState()[key]).toBe(false);
    expect(toggleEditorPanelSectionState(key, false)).toBe(true);
    expect(loadEditorPanelSectionState()[key]).toBe(true);
  });

  it("restores a persisted collapsed state on the next render and expands again", () => {
    const key = `test.restore.${Date.now()}`;
    toggleEditorPanelSectionState(key, true);
    const collapsed = renderToStaticMarkup(
      <CollapsibleSection title="Stroke" storageKey={key}>Stroke controls</CollapsibleSection>,
    );
    expect(collapsed).toContain('aria-expanded="false"');
    expect(collapsed).not.toContain("Stroke controls");
    toggleEditorPanelSectionState(key, false);
    const expanded = renderToStaticMarkup(
      <CollapsibleSection title="Stroke" storageKey={key}>Stroke controls</CollapsibleSection>,
    );
    expect(expanded).toContain('aria-expanded="true"');
    expect(expanded).toContain("Stroke controls");
  });

  it("renders the fixed Export action once", () => {
    const html = renderToStaticMarkup(
      <PropertiesExportAction title="Export" label="Export PNG" onExport={() => {}} />,
    );
    expect(html.match(/data-testid="properties-export-action"/gu)).toHaveLength(1);
    expect(html.match(/<button/gu)).toHaveLength(1);
  });

  it("keeps the panel body scrollable inside its flex container", () => {
    expect(PROPERTIES_PANEL_CONTENT_CLASS).toContain("min-h-0");
    expect(PROPERTIES_PANEL_CONTENT_CLASS).toContain("overflow-y-auto");
  });

  it("uses symmetric vertical padding and hides the collapse chevron when a section is empty", () => {
    const emptyHtml = renderToStaticMarkup(
      <StaticSection title="Effects" emptyState>
        {null}
      </StaticSection>,
    );
    expect(emptyHtml).toContain('class="py-3"');
    expect(emptyHtml).not.toContain("pb-2");
    expect(emptyHtml).not.toContain("aria-expanded");
    expect(emptyHtml).not.toContain("<svg");

    const collapsedHtml = renderToStaticMarkup(
      <CollapsibleSection title="Effects" defaultOpen={false}>
        Body
      </CollapsibleSection>,
    );
    expect(collapsedHtml).toContain('class="py-3"');
    expect(collapsedHtml).not.toContain("pb-2");
    expect(collapsedHtml).toContain('aria-expanded="false"');
  });

  it("auto-collapses Stroke without a chevron or empty row when unset", () => {
    const html = renderToStaticMarkup(
      <StrokeSection
        object={{ id: "r1", kind: "rect", stroke: "transparent", strokeWidth: 0 }}
        edit={() => {}}
        editAndCommit={() => {}}
      />,
    );
    expect(html).not.toContain("aria-expanded");
    expect(html).not.toContain('data-testid="editor-stroke-empty"');
    expect(html).toContain('class="py-3"');
  });
});

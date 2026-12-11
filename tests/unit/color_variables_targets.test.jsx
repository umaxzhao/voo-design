// The colour-variables section's header actions are icon-only buttons. Each one
// must clear the 24x24 minimum of WCAG 2.5.8 (target size), like every other
// control in the inspector, and keep a visible keyboard focus ring.
if (typeof globalThis.window === "undefined") {
  globalThis.window = new EventTarget();
}
if (typeof globalThis.Element === "undefined") {
  globalThis.Element = class Element {};
}

import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en", toggleLocale: () => {} }),
}));

import ColorVariablesSection from "../../src/canvas/components/editor_properties/color_variables_section.jsx";

const MIN_HIT_PX = 24;
const TAILWIND_UNIT_PX = 4;
const noop = () => {};

/** Finds the opening tag of the button carrying the given test id. */
function buttonTag(html, testId) {
  const tags = html.match(/<button\b[^>]*>/g) ?? [];
  return tags.find((tag) => tag.includes(`data-testid="${testId}"`));
}

/** Reads a Tailwind spacing size class (h-6 -> 24) from a tag. */
function sizeOf(tag, axis) {
  const match = tag.match(new RegExp(`class="[^"]*\\b${axis}-(\\d+(?:\\.\\d+)?)\\b`));
  return match ? Number(match[1]) * TAILWIND_UNIT_PX : 0;
}

const renderSection = (props) =>
  renderToStaticMarkup(
    <ColorVariablesSection
      documentId="doc-1"
      onCreate={noop}
      onBind={noop}
      onUpdate={noop}
      onDelete={noop}
      {...props}
    />,
  );

describe("colour-variables header target sizes", () => {
  it("gives the unbound reveal action at least 24x24", () => {
    const html = renderSection({
      object: { id: "rect-1", kind: "rect", fill: "#ff0000" },
      variables: [],
    });
    const tag = buttonTag(html, "editor-variables-add");
    expect(tag).toBeDefined();
    expect(sizeOf(tag, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(sizeOf(tag, "w")).toBeGreaterThanOrEqual(MIN_HIT_PX);
  });

  it("gives the manage action at least 24x24 with a focus ring", () => {
    const html = renderSection({
      object: { id: "rect-1", kind: "rect", fill: "#ff0000", fillVariableId: "v1" },
      variables: [{ id: "v1", name: "Brand", value: "#ff0000" }],
    });
    const tag = buttonTag(html, "editor-variables-manage");
    expect(tag).toBeDefined();
    expect(sizeOf(tag, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(sizeOf(tag, "w")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    // Keyboard users need the same visible ring as the neighbouring controls.
    expect(tag).toContain("focus-visible:ring-1");
  });
});

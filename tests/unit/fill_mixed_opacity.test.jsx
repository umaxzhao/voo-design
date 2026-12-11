import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en", toggleLocale: () => {} }),
}));

import FillPaintRow from "../../src/canvas/components/editor_properties/fill_paint_row.jsx";

const object = { id: "r1", kind: "rect", fill: "#123456", fillOpacity: 1, x: 0, y: 0, width: 20, height: 20 };

function render(selectedPaints) {
  return renderToStaticMarkup(
    <FillPaintRow
      object={object}
      edit={() => {}}
      editAndCommit={() => {}}
      commitNow={() => {}}
      selectedPaints={selectedPaints}
      getBitmap={() => null}
      onRemove={() => {}}
    />,
  );
}

describe("mixed fill opacity", () => {
  it("keeps the opacity control editable when the selection disagrees", () => {
    const markup = render([{ opacity: 1 }, { opacity: 0.5 }]);
    expect(markup).toContain('aria-label="editor.props.opacity"');
    expect(markup).not.toContain('disabled=""');
  });

  it("shows a dash instead of one layer's value", () => {
    const markup = render([{ opacity: 1 }, { opacity: 0.5 }]);
    expect(markup).toContain("—");
  });
});

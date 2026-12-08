import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import EditorLayerLocks from "../../src/canvas/components/editor_layer_locks.jsx";

const model = {
  objects: [],
  t: (key) => key,
  rowSelectedOf: () => false,
  onSelect: () => {},
  onToggle: () => {},
  onRemove: () => {},
  onToggleLock: () => {},
  onToggleLockTransparency: () => {},
};
const render = (node) =>
  renderToStaticMarkup(<EditorLayerLocks model={model} row={{ node, index: 0, depth: 0, position: 0 }} />);

describe("layer lock actions", () => {
  it("offers the transparency lock only for image layers", () => {
    expect(render({ id: "img", kind: "image" })).toContain(
      'data-testid="layer-transparency-lock"',
    );
    expect(render({ id: "rect", kind: "rect" })).not.toContain(
      'data-testid="layer-transparency-lock"',
    );
    expect(render({ id: "text", kind: "text" })).not.toContain(
      'data-testid="layer-transparency-lock"',
    );
  });
});

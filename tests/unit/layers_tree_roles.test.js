import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// axe reported nested-interactive while the layer rows were role="option"
// inside a listbox: each row also holds expand/visibility buttons. The tree
// pattern keeps the rows and their controls without that nesting.
const files = [
  "editor_layers_tree.jsx",
  "editor_layer_row.jsx",
  "editor_canvas_inactive_layers.jsx",
  "editor_canvas_tree_row.jsx",
];
const source = (name) => readFileSync(resolve(__dirname, "../../src/canvas/components", name), "utf8");

describe("layer panel roles", () => {
  it("uses the tree pattern instead of options inside a listbox", () => {
    for (const file of files) {
      const text = source(file);
      expect(text, file).not.toContain('role="option"');
      expect(text, file).toContain('role="treeitem"');
    }
    expect(source("editor_layers_tree.jsx")).toContain('role="tree"');
    expect(source("editor_layers_tree.jsx")).not.toContain('role="listbox"');
  });
});

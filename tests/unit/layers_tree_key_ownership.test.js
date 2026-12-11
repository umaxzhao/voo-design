// A layer row holds buttons (name, eye, lock). They own Enter/Space, but a
// navigation key still belongs to the tree listbox, so arrows keep working
// after clicking a row.
import { describe, expect, it } from "vitest";
import { controlOwnsListKey } from "../../src/canvas/components/editor_canvas_tree_nav.js";

/** A target whose closest() only answers for the given selector tokens. */
function fakeTarget(...tokens) {
  return {
    closest: (selector) => {
      const parts = selector.split(",").map((part) => part.trim());
      const match = tokens.find((token) => parts.includes(token));
      return match ? { matched: match } : null;
    },
  };
}

describe("layers tree key ownership", () => {
  it("lets a row button keep Enter and Space", () => {
    const button = fakeTarget("button");
    expect(controlOwnsListKey(button, "Enter")).toBe(true);
    expect(controlOwnsListKey(button, " ")).toBe(true);
  });

  it("keeps navigation keys for the tree when a row button has focus", () => {
    const button = fakeTarget("button");
    for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "Delete"]) {
      expect(controlOwnsListKey(button, key), key).toBe(false);
    }
  });

  it("always yields to text entry", () => {
    for (const selector of ["input", "textarea", "select", "[contenteditable]"]) {
      const target = fakeTarget(selector);
      expect(controlOwnsListKey(target, "ArrowDown"), selector).toBe(true);
      expect(controlOwnsListKey(target, "Home"), selector).toBe(true);
      expect(controlOwnsListKey(target, "Enter"), selector).toBe(true);
    }
  });

  it("leaves a plain target to the list", () => {
    expect(controlOwnsListKey(fakeTarget(), "ArrowDown")).toBe(false);
    expect(controlOwnsListKey(null, "Enter")).toBe(false);
  });
});

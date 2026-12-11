// The version delete in the History panel was a bare "x" at p-0.5 (~15px),
// title-only (no accessible name), and opacity-0 until the card was hovered.
// On a touch viewport there is no hover, and Tab landed on an invisible
// button: deleting a saved version was undiscoverable without a mouse.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import en from "../../src/shared/i18n/en.js";
import zh from "../../src/shared/i18n/zh.js";

const MIN_HIT_PX = 24;
const TAILWIND_UNIT_PX = 4;

/** Reads a Tailwind spacing size class (h-6 -> 24) from a class string. */
function sizeOf(classes, axis) {
  const match = classes.match(new RegExp(`\\b${axis}-(\\d+(?:\\.\\d+)?)\\b`));
  return match ? Number(match[1]) * TAILWIND_UNIT_PX : 0;
}

const source = readFileSync(
  "src/canvas/components/editor_history_panel.jsx",
  "utf8",
);
// The opening tag of the per-version delete button: its handleDelete onClick
// identifies it (the naming form's cancel button shares the same glyph).
const deleteClick = source.indexOf("handleDelete(ver.id, e)");
const deleteButton =
  deleteClick < 0
    ? ""
    : source.slice(
        source.lastIndexOf("<button", deleteClick),
        source.indexOf(">", deleteClick) + 1,
      );
const deleteClasses =
  deleteButton.match(/className="([^"]*)"/)?.[1] ?? "";

describe("history version delete target", () => {
  it("finds the per-version delete button", () => {
    expect(deleteButton).toContain("handleDelete(ver.id, e)");
  });

  it("gives the delete at least a 24x24 target without growing the row", () => {
    expect(sizeOf(deleteClasses, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(sizeOf(deleteClasses, "w")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    // Negative margins keep the 24px box from pushing the version rows apart,
    // the same pattern as the layer-row disclosure/lock actions.
    expect(deleteClasses).toContain("-my-");
  });

  it("names the button for assistive tech instead of relying on title", () => {
    expect(deleteButton).toContain('aria-label={t("editor.history.deleteVersion")}');
    expect(en["editor.history.deleteVersion"]).toBeTruthy();
    expect(zh["editor.history.deleteVersion"]).toBeTruthy();
  });

  it("is visible on touch and keyboard, not only on card hover", () => {
    // Desktop keeps the quiet hover reveal...
    expect(deleteClasses).toContain("group-hover:opacity-100");
    // ...but a finger has no hover, and Tab must not land on an invisible button.
    expect(deleteClasses).toContain("[@media(hover:none)]:opacity-100");
    expect(deleteClasses).toContain("group-focus-within:opacity-100");
    expect(deleteClasses).toContain("focus-visible:opacity-100");
  });
});

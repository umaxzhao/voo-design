import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Popovers and menus that were missing focus handling now either use the
 * shared non-modal boundary or explicitly hand Tab back to their trigger.
 */
const FIXED = [
  ["src/canvas/components/editor_properties/anchored_adjustment_picker.jsx", /usePopoverFocus\(\{ open: Boolean\(position\), surfaceRef: panelRef, onClose \}\)/],
  ["src/canvas/components/font_picker.jsx", /usePopoverFocus\(\{/],
  ["src/canvas/components/image_to_3d_quick_popover.jsx", /usePopoverFocus\(\{ open: true, surfaceRef: panelRef, onClose \}\)/],
  ["src/canvas/components/flat_select.jsx", /event\.key === "Tab" && open/],
  ["src/canvas/components/welcome_dashboard/welcome_menu_surface.jsx", /event\.key === "Tab"/],
  ["src/canvas/components/editor_family_menu.jsx", /event\.key !== "Escape" && event\.key !== "Tab"/],
  ["src/canvas/components/editor_context_menu.jsx", /opener\?\.focus\?\.\(\{ preventScroll: true \}\)/],
  ["src/canvas/components/welcome_dashboard/welcome_prompt_settings.jsx", /usePopoverFocus\(\{ open: true, surfaceRef: panelRef, onClose \}\)/],
  ["src/canvas/components/editor_properties/auto_layout_advanced_settings.jsx", /usePopoverFocus\(\{/],
];

const source = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

describe("popover focus coverage", () => {
  for (const [file, pattern] of FIXED) {
    it(`${file.split("/").pop()} keeps focus inside or returns it`, () => {
      expect(source(file)).toMatch(pattern);
    });
  }
});

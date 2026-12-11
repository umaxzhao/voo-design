import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Every true modal that previously relied on a hand-rolled (or absent) focus
 * boundary now uses the shared useModalFocus hook and exposes its surface ref.
 */
const FIXED_DIALOGS = [
  ["src/canvas/components/SvgEditModal.jsx", /useModalFocus\(\{ open: isOpen, dialogRef/, /ref=\{dialogRef\}/],
  ["src/canvas/components/chrome_extension_guide_modal.jsx", /useModalFocus\(\{ open, dialogRef, onClose \}\)/, /ref=\{dialogRef\}/],
  ["src/canvas/components/crash_recovery_prompt.jsx", /useModalFocus\(\{\s*open: items\.length > 0,\s*dialogRef: panel/, /ref=\{panel\}/],
  ["src/canvas/components/editor_icon_picker_modal.jsx", /useModalFocus\(\{ open, dialogRef, onClose/, /ref=\{dialogRef\}/],
  ["src/canvas/components/shortcut_reference_modal.jsx", /useModalFocus\(\{ open: isOpen, dialogRef, onClose \}\)/, /ref=\{dialogRef\}/],
  ["src/canvas/components/editor_properties/variables_panel.jsx", /useModalFocus\(\{ open, dialogRef/, /ref=\{dialogRef\}/],
  ["src/canvas/components/onboarding/OnboardingGuide.jsx", /useModalFocus\(\{ open, dialogRef, onClose: handleSkip \}\)/, /ref=\{dialogRef\}/],
];

const source = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

describe("modal focus coverage", () => {
  for (const [file, hook, ref] of FIXED_DIALOGS) {
    it(`${file.split("/").pop()} uses the shared modal focus boundary`, () => {
      const text = source(file);
      expect(text).toMatch(hook);
      expect(text).toMatch(ref);
    });
  }
});

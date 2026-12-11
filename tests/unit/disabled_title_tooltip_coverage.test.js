import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Disabled controls that only had a native title are now wrapped in the
 * shared EditorTooltip, which gives them a focusable group and description.
 */
const MIGRATED = [
  ["src/canvas/components/storyboard_review.jsx", 4],
  ["src/canvas/components/presentation/presentation_viewer.jsx", 2],
  ["src/canvas/components/presentation/presentation_export_dialog.jsx", 1],
];

const source = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

describe("disabled title tooltip coverage", () => {
  for (const [file, expected] of MIGRATED) {
    it(`${file.split("/").pop()} wraps ${expected} disabled title controls`, () => {
      const text = source(file);
      expect(text.match(/<EditorTooltip\b/g)?.length ?? 0).toBe(expected);
    });
  }
});

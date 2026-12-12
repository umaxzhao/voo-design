// The per-slot "✕" on each recommended component slot is icon-only. It must
// clear the 24x24 minimum of WCAG 2.5.8 (target size) like the rest of the
// inspector controls.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en", toggleLocale: () => {} }),
}));

import FrameSlotSection from "../../src/canvas/components/editor_properties/frame_slot_section.jsx";

const MIN_HIT_PX = 24;
const TAILWIND_UNIT_PX = 4;

/** Finds the opening tag of the button carrying the given aria-label. */
function buttonTag(html, label) {
  const tags = html.match(/<button\b[^>]*>/g) ?? [];
  return tags.find((tag) => tag.includes(`aria-label="${label}"`));
}

/** Reads a Tailwind spacing size class (h-6 -> 24) from a tag. */
function sizeOf(tag, axis) {
  const match = tag.match(new RegExp(`class="[^"]*\\b${axis}-(\\d+(?:\\.\\d+)?)\\b`));
  return match ? Number(match[1]) * TAILWIND_UNIT_PX : 0;
}

describe("frame slot remove target", () => {
  it("gives each slot's remove action at least 24x24", () => {
    const html = renderToStaticMarkup(
      <FrameSlotSection
        object={{ id: "f1", kind: "frame", isFrame: true, slot: ["header"] }}
        editAndCommit={vi.fn()}
      />,
    );
    const tag = buttonTag(html, "editor.panel.removeSlot");
    expect(tag).toBeDefined();
    expect(sizeOf(tag, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(sizeOf(tag, "w")).toBeGreaterThanOrEqual(MIN_HIT_PX);
  });
});

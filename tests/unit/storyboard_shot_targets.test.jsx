// The storyboard shot row and clip preview are dense, but their icon-only
// buttons still have to clear the 24x24 minimum of WCAG 2.5.8 (target size),
// like the rest of the editor's compact controls.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import StoryboardReview from "../../src/canvas/components/storyboard_review.jsx";
import { createShot } from "../../src/canvas/storyboard/storyboard_model.js";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key, values) => (values ? `${key}:${JSON.stringify(values)}` : key) }),
}));

const MIN_HIT_PX = 24;
const TAILWIND_UNIT_PX = 4;

/** Finds the opening tag of the element carrying the given test id. */
function tagOf(html, testId) {
  const tags = html.match(/<(?:button|input|select|span)\b[^>]*>/g) ?? [];
  return tags.find((tag) => tag.includes(`data-testid="${testId}"`));
}

/** Reads a Tailwind spacing size class (h-6 -> 24) from a tag. */
function sizeOf(tag, axis) {
  const match = tag.match(new RegExp(`class="[^"]*\\b${axis}-(\\d+(?:\\.\\d+)?)\\b`));
  return match ? Number(match[1]) * TAILWIND_UNIT_PX : 0;
}

const renderReview = (shot) =>
  renderToStaticMarkup(
    <StoryboardReview
      shots={[shot, createShot({ action: "Second shot" })]}
      onChange={() => {}}
      onRemove={() => {}}
      onAdd={() => {}}
      onApprove={() => {}}
      onCancel={() => {}}
      onMove={() => {}}
      onUndo={() => {}}
      onRedo={() => {}}
    />,
  );

describe("storyboard shot target sizes", () => {
  const html = renderReview(
    createShot({
      action: "Open on the skyline",
      duration: 4,
      videoAsset: { url: "blob:clip", duration: 8, width: 320, height: 180 },
      inPoint: 1,
      outPoint: 4,
    }),
  );

  it.each([
    ["storyboard-up-0", "move up"],
    ["storyboard-down-0", "move down"],
    ["shot-preview-play-0", "clip preview play"],
  ])("gives %s (%s) at least 24x24", (testId) => {
    const tag = tagOf(html, testId);
    expect(tag).toBeDefined();
    expect(sizeOf(tag, "h")).toBeGreaterThanOrEqual(MIN_HIT_PX);
    expect(sizeOf(tag, "w")).toBeGreaterThanOrEqual(MIN_HIT_PX);
  });
});

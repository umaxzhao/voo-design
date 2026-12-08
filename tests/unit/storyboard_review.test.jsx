import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import StoryboardReview from "../../src/canvas/components/storyboard_review.jsx";
import { createShot } from "../../src/canvas/storyboard/storyboard_model.js";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key, values) => (values ? `${key}:${JSON.stringify(values)}` : key) }),
}));

describe("storyboard review", () => {
  it("shows editable shots and an explicit approval before video generation", () => {
    const html = renderToStaticMarkup(
      <StoryboardReview
        shots={[createShot({ action: "Open on the skyline", duration: 4 })]}
        onChange={() => {}}
        onRemove={() => {}}
        onAdd={() => {}}
        onApprove={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(html).toContain('data-testid="storyboard-review"');
    expect(html).toContain("Open on the skyline");
    expect(html).toContain("node.storyboard.imagePrompt");
    expect(html).toContain("node.storyboard.motionPrompt");
    expect(html).toContain('data-testid="storyboard-approve"');
    expect(html).toContain("storyboard.approve");
  });
});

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
        shots={[createShot({ action: "Open on the skyline", duration: 4, captionText: "第一行\n第二行", videoAsset: { url: "blob:clip", duration: 8, width: 320, height: 180 }, inPoint: 1, outPoint: 4 })]}
        onChange={() => {}}
        onRemove={() => {}}
        onAdd={() => {}}
        onApprove={() => {}}
        onCancel={() => {}}
        onMove={() => {}}
        onUndo={() => {}}
        onRedo={() => {}}
        canUndo
        canRedo
        movie={{ url: "blob:final", filename: "storyboard-abc-20261208-1200.mp4", srtUrl: "blob:srt", srtFilename: "storyboard-abc-20261208-1200.srt", width: 320, height: 180, duration: 1 }}
        renderProgress={{ fraction: 0.42, shotIndex: 1, shotCount: 2, frame: 12, totalFrames: 30, etaMs: 4200 }}
        onCancelRender={() => {}}
        output={{ aspect: "9:16", quality: "1080p" }}
        onOutputChange={() => {}}
      />,
    );
    expect(html).toContain('data-testid="storyboard-review"');
    expect(html).toContain("Open on the skyline");
    expect(html).toContain("node.storyboard.imagePrompt");
    expect(html).toContain("node.storyboard.motionPrompt");
    expect(html).toContain('data-testid="storyboard-approve"');
    expect(html).toContain("storyboard.approve");
    expect(html).toContain("In point 1");
    expect(html).toContain("Out point 1");
    expect(html).toContain("storyboard.reorderShot");
    expect(html).toContain("shot-preview-0");
    expect(html).toContain("shot-preview-play-0");
    expect(html).toContain("shot-preview-seek-0");
    expect(html).toContain("shot-preview-volume-0");
    expect(html).toContain("blob:clip");
    expect(html).toContain("shot-preview-caption-0");
    expect(html).toContain("storyboard.caption");
    expect(html).toContain("Volume 1");
    expect(html).toContain("Fade in 1");
    expect(html).toContain('data-testid="storyboard-movie-preview"');
    expect(html).toContain('data-testid="storyboard-movie-download"');
    expect(html).toContain("storyboard-abc-20261208-1200.mp4");
    expect(html).toContain('data-testid="storyboard-srt-download"');
    expect(html).toContain("storyboard-abc-20261208-1200.srt");
    expect(html).toContain('data-testid="storyboard-render-progress"');
    expect(html).toContain('data-testid="storyboard-cancel-render"');
    expect(html).toContain("42%");
    expect(html).toContain('data-testid="storyboard-output-preview"');
    expect(html).toContain('data-aspect="9:16"');
    expect(html).toContain("1080×1920");
  });
});

import { describe, expect, it } from "vitest";
import {
  aspectCss,
  fitVideoRect,
  videoOutputDimensions,
} from "../../src/canvas/storyboard/video_output_presets.js";

describe("video output presets", () => {
  it("derives even dimensions from aspect and clarity", () => {
    expect(videoOutputDimensions("16:9", "720p")).toEqual({ width: 1280, height: 720 });
    expect(videoOutputDimensions("9:16", "720p")).toEqual({ width: 720, height: 1280 });
    expect(videoOutputDimensions("1:1", "1080p")).toEqual({ width: 1080, height: 1080 });
    expect(videoOutputDimensions("16:9", "1440p")).toEqual({ width: 2560, height: 1440 });
    expect(aspectCss("9:16")).toBe("9 / 16");
  });

  it("fits without ever changing the source proportions", () => {
    for (const mode of ["cover", "contain"]) {
      const rect = fitVideoRect(320, 180, 180, 320, mode);
      expect(rect.width / rect.height).toBeCloseTo(320 / 180, 5);
    }
    const contain = fitVideoRect(320, 180, 180, 320, "contain");
    expect(contain.width).toBeCloseTo(180, 5);
    expect(contain.y).toBeGreaterThan(0);
    const cover = fitVideoRect(320, 180, 180, 320, "cover");
    expect(cover.height).toBeCloseTo(320, 5);
    expect(cover.x).toBeLessThan(0);
  });
});

import { describe, expect, it } from "vitest";
import {
  computeLocalModelFit,
  formatGigabytes,
  localModelFitText,
} from "../../src/canvas/components/agent-panel/local_model_fit.js";

const GB = 1e9;

describe("local model fit calculation", () => {
  it("formats byte counts as decimal gigabytes", () => {
    expect(formatGigabytes(2_497_281_312)).toBe("2.5 GB");
    expect(formatGigabytes(30_700_000_000)).toBe("30.7 GB");
    expect(formatGigabytes(0)).toBe("0.0 GB");
  });

  it("marks a model that fits in this machine's memory", () => {
    expect(
      computeLocalModelFit({ sizeBytes: 2.5 * GB, totalMemoryBytes: 24 * GB }),
    ).toMatchObject({ fits: true, requiredBytes: 3 * GB, totalMemoryBytes: 24 * GB });
  });

  it("marks a model too large once weights plus headroom exceed memory", () => {
    const fit = computeLocalModelFit({ sizeBytes: 30.7 * GB, totalMemoryBytes: 24 * GB });
    expect(fit.fits).toBe(false);
    expect(fit.requiredBytes).toBeGreaterThan(24 * GB);
  });

  it("treats unknown memory as no constraint", () => {
    expect(computeLocalModelFit({ sizeBytes: 30.7 * GB }).fits).toBe(true);
    expect(computeLocalModelFit({ totalMemoryBytes: 24 * GB }).fits).toBe(true);
  });
});

describe("local model fit labels", () => {
  const totalMemoryBytes = 24 * 1024 ** 3;

  it("shows size and Fits for a runnable model", () => {
    const fit = computeLocalModelFit({ sizeBytes: 2.5 * GB, totalMemoryBytes });
    expect(localModelFitText(fit, { modelId: "qwen3-4b-q4" })).toBe("2.5 GB · Fits");
  });

  it("shows GB numbers and the substitute for a too-large model", () => {
    const fit = computeLocalModelFit({ sizeBytes: 30.7 * GB, totalMemoryBytes });
    const text = localModelFitText(fit, {
      modelId: "qwen4-35b-a3b-iq4xs",
      plannedModelId: "qwen3-4b-q4",
      plannedModelLabel: "Qwen3 4B (Compact)",
    });
    expect(text).toContain("30.7 GB · Too large");
    expect(text).toContain("needs 36.8 GB");
    expect(text).toContain("machine 24.0 GB");
    expect(text).toContain("Will use Qwen3 4B (Compact)");
  });

  it("does not claim a substitute when the model is the planned one", () => {
    const fit = computeLocalModelFit({ sizeBytes: 30.7 * GB, totalMemoryBytes });
    const text = localModelFitText(fit, {
      modelId: "qwen3-4b-q4",
      plannedModelId: "qwen3-4b-q4",
    });
    expect(text).not.toContain("Will use");
  });

  it("returns an empty label without a size", () => {
    expect(localModelFitText(null)).toBe("");
    expect(localModelFitText({ sizeBytes: 0 })).toBe("");
  });

  it("renders a picker table for this machine", () => {
    const candidates = [
      { modelId: "qwen3-4b-q4", sizeBytes: 2.497 * GB },
      { modelId: "qwen4-35b-a3b-iq4xs", sizeBytes: 30.7 * GB },
      { modelId: "qwen4-35b-a3b-q4km", sizeBytes: 33.6 * GB },
    ];
    const rows = candidates.map((candidate) => {
      const fit = computeLocalModelFit({ ...candidate, totalMemoryBytes });
      return [
        candidate.modelId,
        localModelFitText(fit, {
          modelId: candidate.modelId,
          plannedModelId: "qwen3-4b-q4",
          plannedModelLabel: "Qwen3 4B (Compact)",
        }),
      ];
    });
    expect(rows).toEqual([
      ["qwen3-4b-q4", "2.5 GB · Fits"],
      ["qwen4-35b-a3b-iq4xs", "30.7 GB · Too large (needs 36.8 GB, machine 24.0 GB) · Will use Qwen3 4B (Compact)"],
      ["qwen4-35b-a3b-q4km", "33.6 GB · Too large (needs 40.3 GB, machine 24.0 GB) · Will use Qwen3 4B (Compact)"],
    ]);
  });
});

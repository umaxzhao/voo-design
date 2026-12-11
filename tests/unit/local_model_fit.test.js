import { describe, expect, it } from "vitest";
import {
  computeLocalModelFit,
  formatGigabytes,
  localFitMetadata,
  localModelFitText,
} from "../../src/canvas/components/agent-panel/local_model_fit.js";
import { LOCAL_ENGINE_MODEL_GROUP } from "../../src/canvas/components/agent-panel/model_catalog.js";
import {
  estimateKvCacheBytes,
  estimateLocalLlmMemoryBytes,
} from "../../src/shared/local_engine_contract.js";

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
    ).toMatchObject({ fits: true, requiredBytes: 2_650_000_000, totalMemoryBytes: 24 * GB });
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
    expect(text).toContain("needs 30.9 GB");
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
      ["qwen4-35b-a3b-iq4xs", "30.7 GB · Too large (needs 30.9 GB, machine 24.0 GB) · Will use Qwen3 4B (Compact)"],
      ["qwen4-35b-a3b-q4km", "33.6 GB · Too large (needs 33.8 GB, machine 24.0 GB) · Will use Qwen3 4B (Compact)"],
    ]);
  });
});

describe("offline picker state", () => {
  it("shows the static catalog size with a fit-unknown note when the engine is unreachable", () => {
    const metadata = localFitMetadata(
      { id: "local::qwen4-35b-a3b-iq4xs", sizeBytes: 32_935_794_000 },
      null,
    );
    expect(metadata).toEqual({ sizeBytes: 32_935_794_000, offline: true });
    expect(localModelFitText(metadata)).toBe("32.9 GB · Engine offline, fit unknown");
  });

  it("shows nothing offline when the row has no static size", () => {
    expect(localFitMetadata({ id: "local::unknown" }, null)).toBeUndefined();
  });

  it("prefers the live candidate when the engine answers", () => {
    const candidate = {
      modelId: "qwen4-35b-a3b-iq4xs",
      sizeBytes: 32_935_823_904,
      requiredBytes: 39_522_988_685,
      fits: false,
      installed: true,
    };
    const snapshot = {
      totalMemoryBytes: 24 * 1024 ** 3,
      plannedModelId: "qwen3-4b-q4",
      candidates: [candidate],
    };
    expect(localFitMetadata({ id: "local::qwen4-35b-a3b-iq4xs", sizeBytes: 1 }, snapshot)).toEqual({
      ...candidate,
      totalMemoryBytes: snapshot.totalMemoryBytes,
    });
  });
});

describe("static picker metadata", () => {
  it("gives every local picker row a catalog size for the offline note", () => {
    expect(LOCAL_ENGINE_MODEL_GROUP.models.length).toBeGreaterThan(0);
    for (const model of LOCAL_ENGINE_MODEL_GROUP.models) {
      expect(model.sizeBytes, model.id).toBeGreaterThan(0);
    }
  });
});

describe("KV-cache calibration", () => {
  it("predicts the measured Qwen3-4B peak within 0.01 GB", () => {
    const kvCacheBytes = estimateKvCacheBytes({
      layers: 36,
      kvHeads: 8,
      keyLength: 128,
      valueLength: 128,
      contextLength: 32768,
    });
    expect(kvCacheBytes).toBe(2_415_919_104);
    const predicted = estimateLocalLlmMemoryBytes(2_497_281_312, { kvCacheBytes });
    expect(predicted).toBe(5_063_200_416);
    // Measured llama-server peak RSS on this machine: 5.06 GB.
    expect(Math.abs(predicted / 1e9 - 5.06)).toBeLessThan(0.01);
  });

  it("predicts the 35B KV cache at 32k context from its GGUF shape", () => {
    const kvCacheBytes = estimateKvCacheBytes({
      layers: 41,
      kvHeads: 2,
      keyLength: 256,
      valueLength: 256,
      contextLength: 32768,
    });
    expect(kvCacheBytes).toBe(1_375_731_712);
    const predicted = estimateLocalLlmMemoryBytes(32_935_823_904, { kvCacheBytes });
    expect(+(predicted / 1e9).toFixed(2)).toBe(34.46);
  });
});

describe("catalog-only rows", () => {
  it("marks a not-installed model as a catalog size estimate, never as KV 0", () => {
    const metadata = localFitMetadata(
      { id: "local::qwen4-35b-a3b-q4km", sizeBytes: 36_083_870_000 },
      {
        totalMemoryBytes: 24 * 1024 ** 3,
        plannedModelId: "qwen3-4b-q4",
        candidates: [
          {
            modelId: "qwen4-35b-a3b-q4km",
            sizeBytes: 36_083_870_000,
            kvCacheBytes: 0,
            requiredBytes: 36_233_870_000,
            installed: false,
            sizeEstimated: true,
            fits: false,
          },
        ],
      },
    );
    const text = localModelFitText(metadata);
    expect(text).toBe("36.1 GB · Not installed - size estimate from catalog");
    expect(text).not.toContain("0.0 GB");
    expect(text).not.toContain("Will use");
  });
});

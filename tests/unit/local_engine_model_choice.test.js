import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  clearLlmModelDirCache,
  findInstalledLlmModelFile,
  llamaServerStartTimeoutMs,
  scanLlmModelDir,
  localEngineErrorPayload,
  llamaStartTimeoutMessage,
  selectInstalledLlmCandidate,
} from "../../electron/local_engine_server.js";
import { resolveDefaultModelForCapability } from "../../src/shared/local_engine_contract.js";

const GB = 1024 ** 3;
const qwen35b = { modelId: "qwen4-35b-a3b-iq4xs", modelPath: "/models/qwen35b.gguf", sizeBytes: 30_700_000_000 };
const qwen35bHigh = { modelId: "qwen4-35b-a3b-q4km", modelPath: "/models/qwen35b-high.gguf", sizeBytes: 33_600_000_000 };
const qwen4b = { modelId: "qwen3-4b-q4", modelPath: "/models/qwen3-4b.gguf", sizeBytes: 2_497_281_312 };

describe("local LLM default choice", () => {
  it("picks the smallest installed model that fits a 24 GB machine", () => {
    const chosen = selectInstalledLlmCandidate([qwen35b, qwen35bHigh, qwen4b], {
      totalMemoryBytes: 24 * GB,
    });
    expect(chosen.modelId).toBe("qwen3-4b-q4");
  });

  it("ignores an explicit request for a model that cannot fit", () => {
    const chosen = selectInstalledLlmCandidate([qwen35b, qwen4b], {
      totalMemoryBytes: 24 * GB,
      requestedModelId: "qwen4-35b-a3b-iq4xs",
    });
    expect(chosen.modelId).toBe("qwen3-4b-q4");
  });

  it("honours an explicit request when it fits", () => {
    const chosen = selectInstalledLlmCandidate([qwen35b, qwen4b], {
      totalMemoryBytes: 64 * GB,
      requestedModelId: "qwen4-35b-a3b-iq4xs",
    });
    expect(chosen.modelId).toBe("qwen4-35b-a3b-iq4xs");
  });

  it("falls back to the smaller 35B quantization when no compact model is installed", () => {
    const chosen = selectInstalledLlmCandidate([qwen35bHigh, qwen35b], {
      totalMemoryBytes: 24 * GB,
    });
    expect(chosen.modelId).toBe("qwen4-35b-a3b-iq4xs");
  });

  it("returns null when nothing is installed", () => {
    expect(selectInstalledLlmCandidate([], { totalMemoryBytes: 24 * GB })).toBeNull();
  });
});

describe("local LLM default in the model picker", () => {
  const models = [
    { id: "qwen4-35b-a3b-iq4xs", capability: "llm", installed: true, sizeBytes: 30_700_000_000 },
    { id: "qwen3-4b-q4", capability: "llm", installed: true, sizeBytes: 2_497_281_312 },
    { id: "flux2-klein-4b-q4", capability: "image", installed: true, sizeBytes: 5_270_000_000 },
  ];

  it("prefers the smallest installed LLM over catalog order", () => {
    expect(resolveDefaultModelForCapability("llm", models)).toBe("qwen3-4b-q4");
  });

  it("keeps an explicit stored preference", () => {
    expect(
      resolveDefaultModelForCapability("llm", models, { llm: "qwen4-35b-a3b-iq4xs" }),
    ).toBe("qwen4-35b-a3b-iq4xs");
  });

  it("does not reorder non-LLM capabilities", () => {
    expect(resolveDefaultModelForCapability("image", models)).toBe("flux2-klein-4b-q4");
  });
});

describe("llama-server startup deadline and timeout message", () => {
  it("defaults to ten minutes and accepts an env override within bounds", () => {
    expect(llamaServerStartTimeoutMs({})).toBe(600_000);
    expect(llamaServerStartTimeoutMs({ VOO_LLAMA_START_TIMEOUT_MS: "900000" })).toBe(900_000);
    expect(llamaServerStartTimeoutMs({ VOO_LLAMA_START_TIMEOUT_MS: "1" })).toBe(60_000);
    expect(llamaServerStartTimeoutMs({ VOO_LLAMA_START_TIMEOUT_MS: "99999999" })).toBe(1_800_000);
  });

  it("explains the timeout with model, memory and a next step", () => {
    const message = llamaStartTimeoutMessage({
      modelId: "qwen4-35b-a3b-iq4xs",
      modelBytes: 30_700_000_000,
      totalMemoryBytes: 24 * GB,
      timeoutMs: 600_000,
    });
    expect(message).toContain("qwen4-35b-a3b-iq4xs");
    expect(message).toContain("600s");
    expect(message).toContain("30.7 GB");
    expect(message).toContain("24 GB");
    expect(message).toContain("smaller model");
  });
});

describe("installed LLM discovery", () => {
  it("sums all shards before deciding a model fits and falls back to the compact model", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "voo-llm-choice-"));
    try {
      const big = path.join(root, "llama-server", "qwen4-35b-a3b-iq4xs");
      fs.mkdirSync(big, { recursive: true });
      fs.writeFileSync(path.join(big, "Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf"), Buffer.alloc(100));
      fs.writeFileSync(path.join(big, "Qwen4-35B-A3B-UD-IQ4_XS-00002-of-00002.gguf"), Buffer.alloc(50));
      fs.writeFileSync(path.join(big, "mmproj-F16.gguf"), Buffer.alloc(10));
      const companion = path.join(root, "sd-server", "flux2-klein-4b-q4");
      fs.mkdirSync(companion, { recursive: true });
      fs.writeFileSync(path.join(companion, "Qwen3-4B-Q4_K_M.gguf"), Buffer.alloc(20));

      // 160 bytes of 35B weights + the 150 MB runtime overhead does not fit a
      // 150,000,100-byte budget, so the request must fall back.
      const chosen = findInstalledLlmModelFile(root, "qwen4-35b-a3b-iq4xs", {
        totalMemoryBytes: 150_000_100,
      });
      expect(chosen.modelId).toBe("qwen3-4b-q4");
      expect(chosen.substitutedFrom).toBe("qwen4-35b-a3b-iq4xs");

      // With enough memory the explicit request is honoured and its size is the sum of shards.
      const honoured = findInstalledLlmModelFile(root, "qwen4-35b-a3b-iq4xs", {
        totalMemoryBytes: 150_000_200,
      });
      expect(honoured.modelId).toBe("qwen4-35b-a3b-iq4xs");
      expect(honoured.sizeBytes).toBe(160);
      expect(honoured.substitutedFrom).toBeNull();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("local engine error payload", () => {
  it("keeps the timeout code and adds the readable message", () => {
    const payload = localEngineErrorPayload(
      Object.assign(new Error("Local model qwen4-35b-a3b-iq4xs did not start within 600s."), {
        code: "localEngine.runtimeTimeout",
        statusCode: 503,
      }),
    );
    expect(payload).toEqual({
      ok: false,
      error: "localEngine.runtimeTimeout",
      message: "Local model qwen4-35b-a3b-iq4xs did not start within 600s.",
    });
  });

  it("falls back to the message when there is no code", () => {
    expect(localEngineErrorPayload(new Error("boom"))).toEqual({ ok: false, error: "boom" });
  });
});

describe("model directory scan cache", () => {
  it("reuses an unchanged directory scan and rescans after the directory changes", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "voo-scan-cache-"));
    try {
      const dir = path.join(root, "llama-server", "qwen4-35b-a3b-iq4xs");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "a.gguf"), Buffer.alloc(10));
      clearLlmModelDirCache();

      const first = scanLlmModelDir(dir);
      expect(first.entries).toEqual([{ name: "a.gguf", size: 10 }]);
      expect(scanLlmModelDir(dir)).toBe(first); // same object = cache hit

      fs.writeFileSync(path.join(dir, "b.gguf"), Buffer.alloc(5));
      const second = scanLlmModelDir(dir);
      expect(second).not.toBe(first);
      expect(second.entries.map((entry) => entry.name).sort()).toEqual(["a.gguf", "b.gguf"]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // A directory mtime is not a reliable change signal. On a coarse-timestamp
  // filesystem (ext4 over a sandboxed/overlay mount was measured at a whole
  // second here) a file created in the same tick as the cached scan leaves the
  // mtime unchanged, so an mtime-only cache keeps serving the old listing and a
  // newly downloaded shard is invisible until something else touches the dir.
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rescans when a file is added without a directory mtime change", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "voo-scan-coarse-"));
    try {
      const dir = path.join(root, "llama-server", "qwen4-35b-a3b-iq4xs");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "a.gguf"), Buffer.alloc(10));
      clearLlmModelDirCache();

      const first = scanLlmModelDir(dir);
      expect(first.entries).toEqual([{ name: "a.gguf", size: 10 }]);

      // Reproduce the coarse-timestamp filesystem: a file appears while the
      // directory keeps the exact mtime the cache recorded.
      const pinned = fs.statSync(dir);
      const realStatSync = fs.statSync;
      vi.spyOn(fs, "statSync").mockImplementation((target, ...rest) => {
        const stat = realStatSync(target, ...rest);
        if (path.resolve(String(target)) === path.resolve(dir)) stat.mtimeMs = pinned.mtimeMs;
        return stat;
      });

      fs.writeFileSync(path.join(dir, "b.gguf"), Buffer.alloc(5));
      const second = scanLlmModelDir(dir);
      expect(second.entries.map((entry) => entry.name).sort()).toEqual(["a.gguf", "b.gguf"]);
    } finally {
      vi.restoreAllMocks();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("re-decides the planned model after a new shard invalidates the cache", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "voo-scan-plan-"));
    try {
      const big = path.join(root, "llama-server", "qwen4-35b-a3b-iq4xs");
      fs.mkdirSync(big, { recursive: true });
      fs.writeFileSync(path.join(big, "Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf"), Buffer.alloc(100));
      const companion = path.join(root, "sd-server", "flux2-klein-4b-q4");
      fs.mkdirSync(companion, { recursive: true });
      fs.writeFileSync(path.join(companion, "Qwen3-4B-Q4_K_M.gguf"), Buffer.alloc(20));
      clearLlmModelDirCache();

      const before = findInstalledLlmModelFile(root, "qwen4-35b-a3b-iq4xs", {
        totalMemoryBytes: 150_000_150,
      });
      expect(before.modelId).toBe("qwen4-35b-a3b-iq4xs");
      expect(before.sizeBytes).toBe(100);

      // A second shard appears: the directory mtime changes, the cached scan is
      // dropped, and the 35B no longer fits the budget.
      fs.writeFileSync(path.join(big, "Qwen4-35B-A3B-UD-IQ4_XS-00002-of-00002.gguf"), Buffer.alloc(2_000_000));
      const after = findInstalledLlmModelFile(root, "qwen4-35b-a3b-iq4xs", {
        totalMemoryBytes: 150_000_150,
      });
      expect(after.modelId).toBe("qwen3-4b-q4");
      expect(after.substitutedFrom).toBe("qwen4-35b-a3b-iq4xs");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

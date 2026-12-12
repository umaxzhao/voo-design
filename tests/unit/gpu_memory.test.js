import { describe, expect, it, vi } from "vitest";
import {
  classifyGpuMemory,
  createGpuMemoryMonitor,
  gpuOutOfMemoryError,
  parseNvidiaSmiMemory,
  shouldWaitForGpuMemory,
} from "../../electron/gpu_memory.js";

describe("parseNvidiaSmiMemory", () => {
  it("parses total, used and free MiB from the first GPU line", () => {
    expect(parseNvidiaSmiMemory("24576, 22788, 1788\n24576, 100, 24476")).toEqual({
      totalMiB: 24576,
      usedMiB: 22788,
      freeMiB: 1788,
    });
  });

  it("rejects malformed or negative readings", () => {
    expect(parseNvidiaSmiMemory("")).toBeNull();
    expect(parseNvidiaSmiMemory("N/A, N/A, N/A")).toBeNull();
    expect(parseNvidiaSmiMemory("24576, -1, 100")).toBeNull();
    expect(parseNvidiaSmiMemory("0, 0, 0")).toBeNull();
  });
});

describe("classifyGpuMemory", () => {
  const opts = { reserveMiB: 1536, lowMiB: 3072 };
  it("marks pressure from the free amount", () => {
    expect(classifyGpuMemory({ totalMiB: 24576, usedMiB: 20000, freeMiB: 4576 }, opts).pressure).toBe("ok");
    expect(classifyGpuMemory({ totalMiB: 24576, usedMiB: 23000, freeMiB: 1576 }, opts).pressure).toBe("low");
    expect(classifyGpuMemory({ totalMiB: 24576, usedMiB: 22000, freeMiB: 2576 }, opts).pressure).toBe("low");
    expect(classifyGpuMemory({ totalMiB: 24576, usedMiB: 23500, freeMiB: 1076 }, opts).pressure).toBe("critical");
  });

  it("reports unavailable without a reading", () => {
    expect(classifyGpuMemory(null)).toEqual({ available: false, pressure: "unknown" });
  });

  it("only waits on critical pressure", () => {
    expect(shouldWaitForGpuMemory({ available: true, pressure: "critical" })).toBe(true);
    expect(shouldWaitForGpuMemory({ available: true, pressure: "low" })).toBe(false);
    expect(shouldWaitForGpuMemory({ available: false, pressure: "unknown" })).toBe(false);
  });
});

describe("gpuOutOfMemoryError", () => {
  it("recognises the usual CUDA and driver OOM messages", () => {
    for (const text of [
      "CUDA error: out of memory",
      "cudaMalloc failed: insufficient memory",
      "RuntimeError: CUDA out of memory. Tried to allocate 2.00 GiB",
      "failed to allocate 512 MiB",
    ]) {
      expect(gpuOutOfMemoryError(text)?.code).toBe("gpuOutOfMemory");
    }
  });

  it("leaves unrelated failures alone", () => {
    expect(gpuOutOfMemoryError("connection refused")).toBeNull();
    expect(gpuOutOfMemoryError("")).toBeNull();
  });
});

describe("createGpuMemoryMonitor", () => {
  it("is unsupported on platforms without nvidia-smi", async () => {
    const monitor = createGpuMemoryMonitor({ execFileImpl: vi.fn(), platform: "darwin" });
    expect(monitor.supported).toBe(false);
    expect(await monitor.read()).toEqual({ available: false, pressure: "unknown" });
  });

  it("caches readings and invalidates on demand", async () => {
    let clock = 1000;
    const execFileImpl = vi.fn((cmd, args, opts, cb) => cb(null, "24576, 22788, 1788\n"));
    const monitor = createGpuMemoryMonitor({
      execFileImpl,
      platform: "win32",
      ttlMs: 1500,
      now: () => clock,
    });
    expect((await monitor.read()).freeMiB).toBe(1788);
    expect((await monitor.read()).freeMiB).toBe(1788);
    expect(execFileImpl).toHaveBeenCalledTimes(1);
    clock += 2000;
    await monitor.read();
    expect(execFileImpl).toHaveBeenCalledTimes(2);
    monitor.invalidate();
    await monitor.read();
    expect(execFileImpl).toHaveBeenCalledTimes(3);
  });

  it("resolves unavailable when nvidia-smi fails", async () => {
    const monitor = createGpuMemoryMonitor({
      execFileImpl: (cmd, args, opts, cb) => cb(new Error("ENOENT")),
      platform: "win32",
    });
    expect(await monitor.read()).toEqual({ available: false, pressure: "unknown" });
  });

  it("honours a custom reserve", async () => {
    const monitor = createGpuMemoryMonitor({
      execFileImpl: (cmd, args, opts, cb) => cb(null, "24576, 22000, 2576\n"),
      platform: "linux",
      reserveMiB: 4096,
      lowMiB: 8192,
    });
    expect((await monitor.read()).pressure).toBe("critical");
  });
});

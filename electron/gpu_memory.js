/**
 * GPU memory pressure for the local engine's single-GPU queue.
 *
 * Reads nvidia-smi (the same tool the hardware profile already uses) and
 * classifies free VRAM, so a heavy job waits for room instead of starting and
 * taking the whole engine (or the desktop) down with an out-of-memory error.
 * On machines without nvidia-smi every read is `available: false` and callers
 * keep their previous behaviour.
 */

/** Leave this much VRAM free for the driver, WebView2 and other apps. */
export const DEFAULT_GPU_RESERVE_MIB = 1536;
/** Below this the queue reports "low" so the UI can warn before it blocks. */
export const DEFAULT_GPU_LOW_MIB = 3072;
/** nvidia-smi is not free; reuse one reading for a couple of polls. */
export const DEFAULT_GPU_MEMORY_TTL_MS = 1500;

/**
 * Parses `nvidia-smi --query-gpu=memory.total,memory.used,memory.free
 * --format=csv,noheader,nounits` into MiB numbers.
 */
export function parseNvidiaSmiMemory(stdout) {
  const line = String(stdout || "").trim().split(/\r?\n/)[0] || "";
  const parts = line.split(",").map((part) => Number(part.trim()));
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  const [totalMiB, usedMiB, freeMiB] = parts;
  if (totalMiB <= 0) return null;
  return { totalMiB, usedMiB, freeMiB };
}

/**
 * Classifies a reading: `critical` means a new heavy job should wait,
 * `low` means it may start but the UI should warn.
 */
export function classifyGpuMemory(
  sample,
  { reserveMiB = DEFAULT_GPU_RESERVE_MIB, lowMiB = DEFAULT_GPU_LOW_MIB } = {},
) {
  if (!sample) return { available: false, pressure: "unknown" };
  const pressure =
    sample.freeMiB < reserveMiB ? "critical" : sample.freeMiB < lowMiB ? "low" : "ok";
  return { available: true, ...sample, pressure, reserveMiB, lowMiB };
}

/** True when a heavy job must wait rather than start. */
export function shouldWaitForGpuMemory(snapshot) {
  return snapshot?.available === true && snapshot.pressure === "critical";
}

/**
 * Maps an upstream out-of-memory failure to an actionable, non-fatal error.
 * Returns null for every other failure so callers keep their own handling.
 */
export function gpuOutOfMemoryError(message) {
  const text = String(message || "");
  if (!/out of memory|cuda oom|cuda_error_out_of_memory|failed to allocate|insufficient memory/i.test(text)) {
    return null;
  }
  return Object.assign(
    new Error("GPU out of memory: close other GPU apps or unload a local model, then retry."),
    { code: "gpuOutOfMemory" },
  );
}

/**
 * Cached nvidia-smi reader. `read()` never rejects: an unsupported platform,
 * a missing binary or a timeout all resolve to `available: false`.
 */
export function createGpuMemoryMonitor({
  execFileImpl,
  platform = process.platform,
  reserveMiB = DEFAULT_GPU_RESERVE_MIB,
  lowMiB = DEFAULT_GPU_LOW_MIB,
  ttlMs = DEFAULT_GPU_MEMORY_TTL_MS,
  now = Date.now,
} = {}) {
  const unsupported = {
    supported: false,
    read: async () => ({ available: false, pressure: "unknown" }),
    invalidate() {},
  };
  if ((platform !== "win32" && platform !== "linux") || typeof execFileImpl !== "function") {
    return unsupported;
  }
  let cached = null;
  let cachedAt = 0;
  let inFlight = null;
  const run = () =>
    new Promise((resolve) => {
      execFileImpl(
        "nvidia-smi",
        ["--query-gpu=memory.total,memory.used,memory.free", "--format=csv,noheader,nounits"],
        { windowsHide: true, timeout: 2500 },
        (error, stdout) => {
          resolve(
            error
              ? { available: false, pressure: "unknown" }
              : classifyGpuMemory(parseNvidiaSmiMemory(stdout), { reserveMiB, lowMiB }),
          );
        },
      );
    });
  const read = async () => {
    if (cached && now() - cachedAt < ttlMs) return cached;
    if (!inFlight) {
      inFlight = run().then((value) => {
        cached = value;
        cachedAt = now();
        inFlight = null;
        return value;
      });
    }
    return inFlight;
  };
  return {
    supported: true,
    read,
    invalidate() {
      cached = null;
      cachedAt = 0;
    },
  };
}

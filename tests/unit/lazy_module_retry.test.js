import { describe, expect, it, vi } from "vitest";
import { moduleForAttempt } from "../../src/canvas/components/lazy_module.jsx";

describe("LazyModule retry core", () => {
  it("does not reuse a failed attempt, so retry loads again", async () => {
    let calls = 0;
    const load = vi.fn(() => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error("chunk failed"))
        : Promise.resolve({ default: () => null });
    });
    const cache = new Map();

    await expect(moduleForAttempt(load, cache, 0)).rejects.toThrow("chunk failed");
    await expect(moduleForAttempt(load, cache, 1)).resolves.toBeTruthy();

    expect(load).toHaveBeenCalledTimes(2);
    expect(cache.size).toBe(2);
    // Retrying the same attempt reuses its promise; only a new attempt loads.
    moduleForAttempt(load, cache, 1);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

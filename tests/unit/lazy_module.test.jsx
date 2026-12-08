import { describe, expect, it, vi } from "vitest";
import { createResilientLoader } from "../../src/canvas/components/lazy_module.jsx";

describe("createResilientLoader", () => {
  it("retries a failed dynamic import and caches the successful module", async () => {
    const module = { default: () => null };
    const loader = vi
      .fn()
      .mockRejectedValueOnce(
        new Error("Failed to fetch dynamically imported module"),
      )
      .mockResolvedValueOnce(module);
    const load = createResilientLoader(loader);

    await expect(load()).rejects.toThrow("Failed to fetch");
    await expect(load()).resolves.toBe(module);
    // A resolved module is cached: no third import.
    await expect(load()).resolves.toBe(module);

    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("shares one in-flight import between concurrent callers", async () => {
    const module = { default: () => null };
    const loader = vi.fn().mockResolvedValue(module);
    const load = createResilientLoader(loader);

    const [first, second] = await Promise.all([load(), load()]);

    expect(first).toBe(module);
    expect(second).toBe(module);
    expect(loader).toHaveBeenCalledTimes(1);
  });
});

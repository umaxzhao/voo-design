import { afterEach, describe, expect, it, vi } from "vitest";
import { getSetting, setSetting } from "../../src/shared/settings.js";

const KEY = "agent.skills";

afterEach(() => {
  vi.unstubAllGlobals();
  delete globalThis.chrome;
});

describe("settings mirror failures", () => {
  it("rejects when the mirror is the only store and the write fails", async () => {
    vi.stubGlobal("localStorage", {
      setItem() {
        throw new DOMException("quota", "QuotaExceededError");
      },
      removeItem() {},
      getItem() {
        return null;
      },
    });
    await expect(setSetting(KEY, [{ id: "mirror-1" }])).rejects.toThrow();
  });

  it("resolves when the mirror write succeeds", async () => {
    const writes = [];
    vi.stubGlobal("localStorage", {
      setItem(key, value) {
        writes.push([key, value]);
      },
      removeItem() {},
      getItem() {
        return null;
      },
    });
    await expect(setSetting(KEY, [{ id: "mirror-2" }])).resolves.toBeUndefined();
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toBe(KEY);
  });

  it("swallows mirror failures when chrome.storage is available", async () => {
    vi.stubGlobal("localStorage", {
      setItem() {
        throw new DOMException("quota", "QuotaExceededError");
      },
      removeItem() {},
      getItem() {
        return null;
      },
    });
    const stored = {};
    globalThis.chrome = {
      storage: {
        local: {
          get: async () => ({}),
          set: async (values) => Object.assign(stored, values),
        },
      },
    };
    await expect(setSetting(KEY, [{ id: "mirror-3" }])).resolves.toBeUndefined();
    expect(stored[KEY]).toEqual([{ id: "mirror-3" }]);
  });

  it("restores the cache and mirror when the authoritative write fails", async () => {
    const key = "agent.skillGroupOrder";
    const mirror = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (name) => mirror.get(name) ?? null,
      setItem: (name, value) => mirror.set(name, value),
      removeItem: (name) => mirror.delete(name),
    });
    globalThis.chrome = {
      storage: {
        local: {
          get: async () => ({}),
          set: async () => {
            throw new Error("quota");
          },
        },
      },
    };
    await expect(setSetting(key, ["builtin", "installed"])).rejects.toThrow("quota");
    // Reopening the panel reads the cache; a failed write must not look saved.
    expect(getSetting(key)).toBeNull();
    expect(mirror.has(key)).toBe(false);
  });
});

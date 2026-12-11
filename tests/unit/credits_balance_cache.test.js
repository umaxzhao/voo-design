import { beforeEach, describe, expect, it, vi } from "vitest";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
  };
}

describe("cached credits balance", () => {
  beforeEach(() => {
    vi.resetModules();
    globalThis.localStorage = memoryStorage();
    globalThis.window ??= new EventTarget();
  });

  it("seeds the balance from the cache before any request", async () => {
    globalThis.localStorage.setItem("voo.user.creditsBalance", "37");
    const { useUserStore } = await import("../../src/canvas/store/user_store.js");
    expect(useUserStore.getState().creditsBalance).toBe(37);
  });

  it("persists an accepted balance for the next visit", async () => {
    const { useUserStore } = await import("../../src/canvas/store/user_store.js");
    useUserStore.getState().acceptCreditsBalance(12);
    expect(globalThis.localStorage.getItem("voo.user.creditsBalance")).toBe("12");
  });

  it("ignores a corrupt cache", async () => {
    globalThis.localStorage.setItem("voo.user.creditsBalance", "not-a-number");
    const { useUserStore } = await import("../../src/canvas/store/user_store.js");
    expect(useUserStore.getState().creditsBalance).toBeNull();
  });
});

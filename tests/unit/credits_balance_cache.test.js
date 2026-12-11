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
    globalThis.localStorage.setItem("voo.user.creditsBalance", JSON.stringify({ balance: 37, at: Date.now() }));
    const { useUserStore } = await import("../../src/canvas/store/user_store.js");
    expect(useUserStore.getState().creditsBalance).toBe(37);
  });

  it("persists an accepted balance for the next visit", async () => {
    const { useUserStore } = await import("../../src/canvas/store/user_store.js");
    useUserStore.getState().acceptCreditsBalance(12);
    expect(JSON.parse(globalThis.localStorage.getItem("voo.user.creditsBalance"))).toMatchObject({ balance: 12 });
  });

  it("ignores and drops a corrupt cache", async () => {
    globalThis.localStorage.setItem("voo.user.creditsBalance", "not-json");
    const { useUserStore } = await import("../../src/canvas/store/user_store.js");
    expect(useUserStore.getState().creditsBalance).toBeNull();
    expect(globalThis.localStorage.getItem("voo.user.creditsBalance")).toBeNull();
  });

  it("ignores an expired cache", async () => {
    globalThis.localStorage.setItem("voo.user.creditsBalance",
      JSON.stringify({ balance: 37, at: Date.now() - 25 * 60 * 60 * 1000 }));
    const { useUserStore } = await import("../../src/canvas/store/user_store.js");
    expect(useUserStore.getState().creditsBalance).toBeNull();
  });

  it("clears the cache when the visitor signs out", async () => {
    globalThis.localStorage.setItem("voo.user.creditsBalance", JSON.stringify({ balance: 9, at: Date.now() }));
    const { useUserStore } = await import("../../src/canvas/store/user_store.js");
    // A session switch to nobody is the same code path as signing out.
    await useUserStore.getState().adoptDesktopSession({ token: "", user: "" });
    expect(globalThis.localStorage.getItem("voo.user.creditsBalance")).toBeNull();
  });
});

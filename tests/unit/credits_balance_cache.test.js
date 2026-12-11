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

  it("uses a configurable TTL with the 24 hour default", async () => {
    globalThis.localStorage.setItem("voo.user.creditsBalance",
      JSON.stringify({ balance: 37, at: Date.now() - 2000 }));
    const mod = await import("../../src/canvas/store/user_store.js");
    expect(mod.creditsBalanceCacheTtl()).toBe(24 * 60 * 60 * 1000);
    expect(mod.useUserStore.getState().creditsBalance).toBe(37);
    // A shorter TTL (a deployment or test override) expires the same entry.
    mod.setCreditsBalanceCacheTtl(1000);
    expect(mod.readCachedCreditsBalance()).toBeNull();
    expect(globalThis.localStorage.getItem("voo.user.creditsBalance")).toBeNull();
    mod.setCreditsBalanceCacheTtl(24 * 60 * 60 * 1000);
  });

  it("reads the TTL from the environment when configured", async () => {
    vi.stubEnv("VITE_CREDITS_BALANCE_TTL_MS", "1500");
    try {
      vi.resetModules();
      const mod = await import("../../src/canvas/store/user_store.js");
      expect(mod.creditsBalanceCacheTtl()).toBe(1500);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("keeps a zero balance visible instead of hiding it", async () => {
    const { useUserStore } = await import("../../src/canvas/store/user_store.js");
    useUserStore.getState().acceptCreditsBalance(0);
    expect(useUserStore.getState().creditsBalance).toBe(0);
    expect(JSON.parse(globalThis.localStorage.getItem("voo.user.creditsBalance")).balance).toBe(0);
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

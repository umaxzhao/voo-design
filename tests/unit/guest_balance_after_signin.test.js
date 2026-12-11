import { beforeEach, describe, expect, it, vi } from "vitest";

// The account service is unreachable in this test: sign-in still succeeds,
// but the fresh balance can never arrive to overwrite the cached one.
vi.mock("../../src/canvas/auth_client.js", async (importOriginal) => ({
  ...(await importOriginal()),
  loginAccount: vi.fn(async () => ({ id: "u1", email: "a@b.c", name: "A" })),
  registerAccount: vi.fn(async () => ({ id: "u2", email: "n@b.c", name: "N" })),
  startOAuth: vi.fn(async () => ({ id: "u3", email: "o@b.c", name: "O" })),
  fetchCreditsPricing: vi.fn(async () => {
    throw new Error("offline");
  }),
}));

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
  };
}

// The trial balance is cached for the signed-out visitor. It belongs to the
// guest trial, not to the account that signs in next, so it must not survive
// as the account's balance when the server cannot be reached to replace it.
describe("the cached trial balance across sign-in", () => {
  beforeEach(() => {
    vi.resetModules();
    globalThis.localStorage = memoryStorage();
    globalThis.window ??= new EventTarget();
    globalThis.localStorage.setItem(
      "voo.user.creditsBalance",
      JSON.stringify({ balance: 0, at: Date.now() }),
    );
  });

  it("is dropped when a visitor signs in", async () => {
    const { useUserStore } = await import("../../src/canvas/store/user_store.js");
    expect(useUserStore.getState().creditsBalance).toBe(0);
    await useUserStore.getState().login({ email: "a@b.c", password: "secret1" });
    expect(useUserStore.getState().user.isLoggedIn).toBe(true);
    expect(useUserStore.getState().creditsBalance).toBeNull();
    expect(globalThis.localStorage.getItem("voo.user.creditsBalance")).toBeNull();
  });

  it("is dropped when a visitor registers", async () => {
    const { useUserStore } = await import("../../src/canvas/store/user_store.js");
    await useUserStore.getState().register({
      email: "n@b.c",
      name: "N",
      password: "secret1",
    });
    expect(useUserStore.getState().user.isLoggedIn).toBe(true);
    expect(useUserStore.getState().creditsBalance).toBeNull();
    expect(globalThis.localStorage.getItem("voo.user.creditsBalance")).toBeNull();
  });

  it("is dropped after an OAuth sign-in", async () => {
    const { useUserStore } = await import("../../src/canvas/store/user_store.js");
    await useUserStore.getState().loginWithOAuth("github");
    expect(useUserStore.getState().user.isLoggedIn).toBe(true);
    expect(useUserStore.getState().creditsBalance).toBeNull();
    expect(globalThis.localStorage.getItem("voo.user.creditsBalance")).toBeNull();
  });
});

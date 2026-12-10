import { afterEach, describe, expect, it, vi } from "vitest";

if (typeof globalThis.window === "undefined") globalThis.window = new EventTarget();

const load = async () => {
  vi.resetModules();
  return import("../../src/canvas/components/import_warnings_store.js");
};

afterEach(() => vi.useRealTimers());

describe("import warnings store", () => {
  it("shares one notice between every consumer", async () => {
    const { subscribeImportWarnings, getImportWarnings } = await load();
    const first = vi.fn();
    const second = vi.fn();
    const offFirst = subscribeImportWarnings(first);
    const offSecond = subscribeImportWarnings(second);
    window.dispatchEvent(new CustomEvent("voo:import-warnings", { detail: { warnings: ["use-missing-target"] } }));
    expect(getImportWarnings()).toMatchObject({ reasons: ["use-missing-target"] });
    expect(first).toHaveBeenCalled();
    expect(second).toHaveBeenCalled();
    offFirst();
    offSecond();
  });

  it("clears the notice after its timeout", async () => {
    vi.useFakeTimers();
    const { subscribeImportWarnings, getImportWarnings } = await load();
    const off = subscribeImportWarnings(() => {});
    window.dispatchEvent(new CustomEvent("voo:import-warnings", { detail: { warnings: ["a"] } }));
    expect(getImportWarnings()).toMatchObject({ reasons: ["a"] });
    vi.advanceTimersByTime(8000);
    expect(getImportWarnings()).toBeNull();
    off();
  });
});

describe("import warnings queue", () => {
  it("keeps reasons from several imports", async () => {
    const { subscribeImportWarnings, getImportWarnings } = await load();
    const off = subscribeImportWarnings(() => {});
    window.dispatchEvent(new CustomEvent("voo:import-warnings", { detail: { warnings: ["use-external-href"] } }));
    window.dispatchEvent(new CustomEvent("voo:import-warnings", { detail: { warnings: ["use-missing-target", "use-external-href"] } }));
    expect(getImportWarnings().reasons).toEqual(["use-external-href", "use-missing-target"]);
    expect(getImportWarnings().extra).toBe(0);
    off();
  });

  it("counts what does not fit and says how many are left", async () => {
    const { subscribeImportWarnings, getImportWarnings } = await load();
    const off = subscribeImportWarnings(() => {});
    const many = Array.from({ length: 14 }, (_, index) => `reason-${index}`);
    window.dispatchEvent(new CustomEvent("voo:import-warnings", { detail: { warnings: many } }));
    expect(getImportWarnings().reasons).toHaveLength(10);
    expect(getImportWarnings().extra).toBe(4);
    off();
  });
});

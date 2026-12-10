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
    expect(getImportWarnings()).toEqual(["use-missing-target"]);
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
    expect(getImportWarnings()).toEqual(["a"]);
    vi.advanceTimersByTime(8000);
    expect(getImportWarnings()).toBeNull();
    off();
  });
});

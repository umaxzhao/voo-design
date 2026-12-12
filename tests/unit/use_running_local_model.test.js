import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Minimal hook harness: call the hook as a function, keep its state and effects.
const hooks = vi.hoisted(() => ({ active: false, effects: [], state: null }));
vi.mock("react", async (original) => {
  const actual = await original();
  return {
    ...actual,
    useState: (initial) => {
      if (!hooks.active) return actual.useState(initial);
      hooks.state = initial;
      return [hooks.state, (next) => {
        hooks.state = typeof next === "function" ? next(hooks.state) : next;
      }];
    },
    useEffect: (effect, deps) => {
      if (hooks.active) hooks.effects.push(effect);
      else actual.useEffect(effect, deps);
    },
  };
});

const client = vi.hoisted(() => ({
  fetchVooEngineHealth: vi.fn(),
  fetchVooEnginePlannedLlm: vi.fn(),
  resolveVooEngineEndpoint: vi.fn(async () => "http://127.0.0.1:8080"),
}));
vi.mock("../../src/shared/voo_engine_client.js", () => client);

import { useRunningLocalModel } from "../../src/canvas/components/agent-panel/use_running_local_model.js";

const flush = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  hooks.active = true;
  hooks.effects = [];
  hooks.state = null;
  client.fetchVooEngineHealth.mockReset().mockResolvedValue({
    ok: true,
    memory: { loadedModels: [{ capability: "llm", modelId: "qwen3-4b" }] },
  });
  client.fetchVooEnginePlannedLlm.mockReset();
  client.resolveVooEngineEndpoint.mockReset().mockResolvedValue("http://127.0.0.1:8080");
  // Only fake the poll timer: setImmediate must stay real so the test can
  // flush the hook's promise chain.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  hooks.active = false;
  vi.useRealTimers();
});

describe("useRunningLocalModel polling", () => {
  it("reschedules after a successful health read", async () => {
    useRunningLocalModel("local::qwen3-4b", {});
    expect(hooks.effects).toHaveLength(1);
    const cleanup = hooks.effects[0]();

    await flush();

    expect(hooks.state).toEqual({
      modelId: "local::qwen3-4b",
      loadedModelId: "local::qwen3-4b",
    });
    expect(vi.getTimerCount()).toBe(1);
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the loading cadence while a turn waits for the model", async () => {
    client.fetchVooEngineHealth.mockResolvedValue({ ok: true, memory: { loadedModels: [] } });
    client.fetchVooEnginePlannedLlm.mockResolvedValue({ ok: true, modelId: "qwen3-4b" });
    useRunningLocalModel("local::qwen3-4b", { busy: true, loadingPollMs: 250, idlePollMs: 5000 });
    const cleanup = hooks.effects[0]();

    await flush();

    expect(hooks.state).toEqual({
      modelId: "local::qwen3-4b",
      loadedModelId: null,
    });
    expect(vi.getTimerCount()).toBe(1);
    cleanup();
  });

  it("does not probe the default port when no endpoint is resolved", async () => {
    client.resolveVooEngineEndpoint.mockResolvedValue(null);
    useRunningLocalModel("local::qwen3-4b", {});
    const cleanup = hooks.effects[0]();

    await flush();

    expect(client.fetchVooEngineHealth).not.toHaveBeenCalled();
    expect(client.fetchVooEnginePlannedLlm).not.toHaveBeenCalled();
    expect(hooks.state).toEqual({ modelId: null, loadedModelId: null });
    expect(vi.getTimerCount()).toBe(1);
    cleanup();
  });
});

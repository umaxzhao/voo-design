import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AgentAttachControl from "../../src/canvas/components/agent-panel/agent_attach_control.jsx";
import { getModelDisplayParts } from "../../src/canvas/components/agent-panel/model_catalog.js";
import {
  isLocalModelLoading,
  loadedLocalLlmModelId,
  nextLocalModelPollMs,
  localImageInputState,
  plannedLocalLlmModelId,
  resolveEffectiveLocalModel,
} from "../../src/canvas/components/agent-panel/local_runtime_model.js";
import AgentBusyStatus from "../../src/canvas/components/agent-panel/agent_busy_status.jsx";
import { getDesignBotById } from "../../src/shared/agent_persona.js";
import extendedEn from "../../src/shared/i18n/extended-en.js";
import extendedZh from "../../src/shared/i18n/extended-zh.js";

describe("running local model label", () => {
  it("reads the loaded LLM id from the engine health snapshot", () => {
    const health = {
      ok: true,
      memory: {
        loadedModels: [
          { modelId: "qwen-image-2.1-q4", capability: "image" },
          { modelId: "qwen3-4b-q4", capability: "llm" },
        ],
      },
    };
    expect(loadedLocalLlmModelId(health)).toBe("qwen3-4b-q4");
  });

  it("returns null for malformed or empty health payloads", () => {
    expect(loadedLocalLlmModelId(null)).toBeNull();
    expect(loadedLocalLlmModelId({ memory: {} })).toBeNull();
    expect(loadedLocalLlmModelId({ memory: { loadedModels: [{ capability: "llm" }] } })).toBeNull();
    expect(loadedLocalLlmModelId({ memory: { loadedModels: [{ capability: "image", modelId: "x" }] } })).toBeNull();
  });

  it("shows the running engine model instead of the requested one", () => {
    expect(
      resolveEffectiveLocalModel({
        requestedModelId: "local::qwen4-35b-a3b-iq4xs",
        loadedModelId: "qwen3-4b-q4",
      }),
    ).toBe("local::qwen3-4b-q4");
  });

  it("uses the planned model before the first request", () => {
    const plan = { ok: true, modelId: "qwen3-4b-q4", substitutedFrom: "qwen4-35b-a3b-iq4xs" };
    expect(
      resolveEffectiveLocalModel({
        requestedModelId: "local::qwen4-35b-a3b-iq4xs",
        plannedModelId: plannedLocalLlmModelId(plan),
      }),
    ).toBe("local::qwen3-4b-q4");
    expect(plannedLocalLlmModelId({ ok: false })).toBeNull();
  });

  it("prefers the loaded model over the plan and keeps the request when unknown", () => {
    expect(
      resolveEffectiveLocalModel({
        requestedModelId: "local::qwen4-35b-a3b-iq4xs",
        loadedModelId: "qwen3-4b-q4",
        plannedModelId: "qwen4-35b-a3b-iq4xs",
      }),
    ).toBe("local::qwen3-4b-q4");
    expect(resolveEffectiveLocalModel({ requestedModelId: "local::qwen4-35b-a3b-iq4xs" })).toBe(
      "local::qwen4-35b-a3b-iq4xs",
    );
  });

  it("does not override non-local models", () => {
    expect(
      resolveEffectiveLocalModel({
        requestedModelId: "credits::gemini-4-neon",
        loadedModelId: "qwen3-4b-q4",
      }),
    ).toBeNull();
  });
});

describe("image input gating", () => {
  it("disables images for a text-only local model with an explanation", () => {
    expect(localImageInputState("local::qwen3-4b-q4")).toEqual({
      supported: false,
      messageKey: "agent.panel.imageInputUnsupported",
    });
  });

  it("keeps images for a vision-capable local model", () => {
    expect(localImageInputState("local::qwen4-35b-a3b-iq4xs")).toEqual({
      supported: true,
      messageKey: "",
    });
  });

  it("leaves cloud models on their existing behaviour", () => {
    expect(localImageInputState("credits::gemini-4-neon")).toEqual({
      supported: true,
      messageKey: "",
    });
  });

  it("hides image input immediately on the first turn when the planned model is text-only", () => {
    const effective = resolveEffectiveLocalModel({
      requestedModelId: "local::qwen4-35b-a3b-iq4xs",
      plannedModelId: "qwen3-4b-q4",
    });
    expect(localImageInputState(effective)).toEqual({
      supported: false,
      messageKey: "agent.panel.imageInputUnsupported",
    });
  });

  it("ships the explanation in both locales", () => {
    expect(extendedEn["agent.panel.imageInputUnsupported"]).toContain("text-only");
    expect(extendedZh["agent.panel.imageInputUnsupported"]).toContain("图片输入");
  });
});

describe("composer attach control", () => {
  const t = (key) => key;
  const references = { addFiles: () => {} };

  it("disables the picker and explains why for a text-only model", () => {
    const html = renderToStaticMarkup(
      React.createElement(AgentAttachControl, {
        references,
        supported: false,
        message: "text only",
        t,
      }),
    );
    expect(html.match(/disabled=""/g)).toHaveLength(2); // hidden input + button
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('aria-label="text only"');
    expect(html).toContain('title="text only"');
  });

  it("keeps the picker enabled for a vision-capable model", () => {
    const html = renderToStaticMarkup(
      React.createElement(AgentAttachControl, { references, supported: true, t }),
    );
    expect(html).not.toContain('disabled=""');
    expect(html).not.toContain('aria-disabled="true"');
    expect(html).toContain('aria-label="welcome.prompt.addAttachment"');
  });
});

describe("picker label for the compact local model", () => {
  it("renders a human label for the model the engine actually runs", () => {
    const parts = getModelDisplayParts("local::qwen3-4b-q4");
    expect(parts.platformName).toBe("VOO Local Engine");
    expect(parts.modelName).toBe("Qwen3 4B (Compact)");
  });
});

describe("local model loading state", () => {
  it("is loading only while a local turn runs before the model loaded", () => {
    expect(
      isLocalModelLoading({ busy: true, modelId: "local::qwen3-4b-q4", loadedModelId: null }),
    ).toBe(true);
    expect(
      isLocalModelLoading({ busy: true, modelId: "local::qwen3-4b-q4", loadedModelId: "local::qwen3-4b-q4" }),
    ).toBe(false);
    expect(isLocalModelLoading({ busy: false, modelId: "local::qwen3-4b-q4" })).toBe(false);
    expect(isLocalModelLoading({ busy: true, modelId: "credits::gemini-4-neon" })).toBe(false);
  });

  it("renders a spinner and the model name during the cold start", () => {
    const t = (key, vars) =>
      key === "agent.panel.loadingLocalModel"
        ? `Loading local model ${vars.model}…`
        : key;
    const html = renderToStaticMarkup(
      React.createElement(AgentBusyStatus, {
        bot: getDesignBotById("general"),
        t,
        localModelLoading: true,
        localModelName: "Qwen3 4B (Compact)",
      }),
    );
    expect(html).toContain('data-testid="local-model-spinner"');
    expect(html).toContain("Loading local model Qwen3 4B (Compact)");
  });

  it("returns to the stream text once loaded and ships the copy in both locales", () => {
    const t = (key) => key;
    const html = renderToStaticMarkup(
      React.createElement(AgentBusyStatus, {
        bot: getDesignBotById("general"),
        t,
        streamingText: "Placing editable elements…",
      }),
    );
    expect(html).toContain("Placing editable elements…");
    expect(html).not.toContain('data-testid="local-model-spinner"');
    expect(extendedEn["agent.panel.loadingLocalModel"]).toContain("{model}");
    expect(extendedZh["agent.panel.loadingLocalModel"]).toContain("{model}");
  });
});

describe("adaptive local model polling", () => {
  it("polls every 500 ms while loading and 4 s when warm or idle", () => {
    expect(nextLocalModelPollMs({ busy: true, loadedModelId: null })).toBe(500);
    expect(nextLocalModelPollMs({ busy: true, loadedModelId: "local::qwen3-4b-q4" })).toBe(4000);
    expect(nextLocalModelPollMs({ busy: false, loadedModelId: null })).toBe(4000);
    expect(nextLocalModelPollMs({})).toBe(4000);
  });

  it("cuts the worst-case loading-label lag from 4 s to 0.5 s", () => {
    const beforeLagMs = 4000;
    const afterLagMs = nextLocalModelPollMs({ busy: true, loadedModelId: null });
    expect(afterLagMs).toBe(500);
    expect(afterLagMs).toBeLessThan(beforeLagMs);
    expect(beforeLagMs - afterLagMs).toBe(3500);
  });
});

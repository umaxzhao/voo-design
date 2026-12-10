import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AgentAttachControl from "../../src/canvas/components/agent-panel/agent_attach_control.jsx";
import { getModelDisplayParts } from "../../src/canvas/components/agent-panel/model_catalog.js";
import {
  loadedLocalLlmModelId,
  localImageInputState,
  resolveRunningLocalModel,
} from "../../src/canvas/components/agent-panel/local_runtime_model.js";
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
    expect(resolveRunningLocalModel("local::qwen4-35b-a3b-iq4xs", "qwen3-4b-q4")).toBe(
      "local::qwen3-4b-q4",
    );
    expect(resolveRunningLocalModel("local::qwen3-4b-q4", "qwen3-4b-q4")).toBe(
      "local::qwen3-4b-q4",
    );
  });

  it("only overrides local models and only when something is loaded", () => {
    expect(resolveRunningLocalModel("credits::gemini-4-neon", "qwen3-4b-q4")).toBeNull();
    expect(resolveRunningLocalModel("local::qwen4-35b-a3b-iq4xs", null)).toBeNull();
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

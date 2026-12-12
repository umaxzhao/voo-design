import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CODEX_MODELS,
  DEFAULT_CODEX_MODEL,
  PREFERRED_CODEX_MODEL,
  resolveCodexModelPreference,
} from "../../src/shared/agent-defaults.js";
import {
  AGENT_DEFAULT_MODELS,
  applyAgentModel,
  codexDefaultModel,
} from "../../src/canvas/components/onboarding/onboarding_agent_model.js";
import { getSetting, setSetting } from "../../src/shared/settings.js";
import { AGENT_SETTING } from "../../src/canvas/agent/agent-settings.js";
import { resolveAgentProvider } from "../../src/canvas/agent/agent_provider.js";
import { AUTH_TOKEN_STORAGE_KEY } from "../../src/shared/auth_storage_keys.js";
import {
  DEFAULT_FALLBACK_CLOUD_MODELS,
  isSupportedCloudModel,
} from "../../src/shared/cloud_models_catalog.js";
import {
  VOO_CLOUD_DEFAULT_AGENT_MODEL,
  VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID,
  VOO_CLOUD_PREFERRED_LLM_MODEL_ID,
  applyAccountCloudDefaults,
  resolveVooCloudModelPreference,
  vooCloudDefaultAgentModel,
} from "../../src/canvas/components/onboarding/account_defaults.js";

function installMemoryStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
  };
}

beforeEach(() => {
  installMemoryStorage();
});

describe("Codex 6.3 preference", () => {
  it("keeps the existing Codex default until 6.3 is advertised", () => {
    expect(DEFAULT_CODEX_MODEL).toBe("gpt-6-astra");
    expect(CODEX_MODELS[0]).toEqual({ id: "gpt-6-astra", label: "GPT-6 Astra" });
    expect(PREFERRED_CODEX_MODEL).toBe("gpt-6.3-astra");
  });

  it("prefers 6.3 when the live Codex catalog contains it", () => {
    expect(
      resolveCodexModelPreference({
        availableIds: ["codex:gpt-6.3-astra", "codex:gpt-6.2-astra"],
      }),
    ).toMatchObject({
      modelId: "gpt-6.3-astra",
      state: "preferred",
      preferredAvailable: true,
    });
  });

  it("reports 6.3 as unavailable instead of silently substituting it", () => {
    expect(
      resolveCodexModelPreference({
        availableIds: ["gpt-6.2-astra", "gpt-6-astra"],
      }),
    ).toMatchObject({
      modelId: "gpt-6-astra",
      state: "unavailable",
      preferredModelId: "gpt-6.3-astra",
      preferredAvailable: false,
    });
  });

  it("claims nothing about availability while the CLI is offline", () => {
    expect(resolveCodexModelPreference()).toMatchObject({
      modelId: "gpt-6-astra",
      state: "offline",
      preferredAvailable: null,
    });
  });

  it("never replaces an explicit saved choice", () => {
    expect(
      resolveCodexModelPreference({
        availableIds: ["gpt-6.3-astra"],
        explicitModel: "codex:gpt-6.2-astra",
      }),
    ).toMatchObject({
      modelId: "gpt-6.2-astra",
      state: "explicit",
      preferredAvailable: true,
    });
  });

  it("uses the preferred model in onboarding only when discovered", () => {
    expect(codexDefaultModel([{ id: "codex:gpt-6.3-astra" }])).toBe(
      "codex:gpt-6.3-astra",
    );
    expect(codexDefaultModel([{ id: "codex:gpt-6.2-astra" }])).toBe(
      "codex:gpt-6-astra",
    );
    expect(codexDefaultModel(null)).toBe("codex:gpt-6-astra");
  });

  it("persists the existing default when the Codex catalog is offline", () => {
    applyAgentModel("codex");
    expect(getSetting(AGENT_SETTING.MODEL)).toBe(AGENT_DEFAULT_MODELS.codex);
  });

  it("shows 6.3 as a selectable entry when the live catalog lacks it", async () => {
    vi.resetModules();
    const { refreshModelCatalog } = await import(
      "../../src/canvas/components/agent-panel/model_discovery.js"
    );
    const { availableModelGroups } = await import(
      "../../src/canvas/components/agent-panel/model_catalog.js"
    );
    await refreshModelCatalog({
      connect: async () => ({
        models: [
          { id: "gpt-6.2-astra", label: "GPT-6.2 Astra" },
          { id: "gpt-6-astra", label: "GPT-6 Astra" },
        ],
      }),
    });
    const codex = availableModelGroups([]).find(
      (group) => group.cliId === "codex",
    );
    expect(codex.models[0]).toMatchObject({
      id: "codex:gpt-6.3-astra",
      label: "GPT-6.3 Astra",
    });
    expect(codex.models[0].unavailable).toBeUndefined();
    expect(codex.models.map((model) => model.id)).toContain(
      "codex:gpt-6.2-astra",
    );
  });

  it("accepts an explicit 6.3 cloud selection and routes it as OpenAI text", async () => {
    globalThis.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "tok_astra");
    const resolved = await resolveAgentProvider("credits::gpt-6.3-astra");
    expect(resolved.config).toMatchObject({
      apiKey: "tok_astra",
      baseUrl: "https://voo.run/v1/ai/openai/v1",
      model: "gpt-6.3-astra",
    });
  });

  it("lets the server catalog surface 6.3 without claiming it offline", () => {
    expect(
      isSupportedCloudModel({
        id: "gpt-6.3-astra",
        kind: "text",
        upstream: "openai",
      }),
    ).toBe(true);
    expect(
      DEFAULT_FALLBACK_CLOUD_MODELS.some(
        (model) => model.id === "gpt-6.3-astra",
      ),
    ).toBe(false);
  });
});

describe("VOO Cloud 6.3 preference", () => {
  it("prefers 6.3 for the Cloud default when the catalog offers it", () => {
    expect(
      resolveVooCloudModelPreference({
        availableIds: ["voo-trial", VOO_CLOUD_PREFERRED_LLM_MODEL_ID],
      }),
    ).toMatchObject({
      modelId: VOO_CLOUD_PREFERRED_LLM_MODEL_ID,
      state: "preferred",
      preferredAvailable: true,
    });
    expect(
      vooCloudDefaultAgentModel(["voo-trial", VOO_CLOUD_PREFERRED_LLM_MODEL_ID]),
    ).toBe(`credits::${VOO_CLOUD_PREFERRED_LLM_MODEL_ID}`);
  });

  it("keeps and reports the existing Cloud default when 6.3 is unavailable", () => {
    expect(
      resolveVooCloudModelPreference({
        availableIds: ["voo-trial", "gpt-6.2-astra"],
      }),
    ).toMatchObject({
      modelId: "voo-trial",
      state: "unavailable",
      preferredModelId: VOO_CLOUD_PREFERRED_LLM_MODEL_ID,
      preferredAvailable: false,
    });
    expect(vooCloudDefaultAgentModel(["voo-trial", "gpt-6.2-astra"])).toBe(
      VOO_CLOUD_DEFAULT_AGENT_MODEL,
    );
  });

  it("claims nothing about Cloud availability while offline", () => {
    expect(resolveVooCloudModelPreference()).toMatchObject({
      modelId: "voo-trial",
      state: "offline",
      preferredAvailable: null,
    });
  });

  it("shows 6.3 as a disabled Cloud entry when the catalog lacks it", async () => {
    const { withPreferredCloudModel } = await import(
      "../../src/canvas/components/agent-panel/model_catalog.js"
    );
    const models = [
      { id: "credits::voo-trial", label: "Test Model" },
      { id: "credits::gpt-6.2-astra", label: "GPT-6.2 Astra" },
    ];
    expect(withPreferredCloudModel(models)[0]).toMatchObject({
      id: `credits::${VOO_CLOUD_PREFERRED_LLM_MODEL_ID}`,
      unavailable: true,
    });
    expect(withPreferredCloudModel([{ id: "credits::voo-trial" }])).toHaveLength(1);
    expect(
      withPreferredCloudModel([
        { id: `credits::${VOO_CLOUD_PREFERRED_LLM_MODEL_ID}` },
      ])[0].unavailable,
    ).toBeUndefined();
  });

  it("never reroutes an explicit unavailable 6.3 selection", async () => {
    const resolved = resolveVooCloudModelPreference({
      availableIds: ["voo-trial"],
      explicitModel: `credits::${VOO_CLOUD_PREFERRED_LLM_MODEL_ID}`,
    });
    expect(resolved).toMatchObject({
      modelId: VOO_CLOUD_PREFERRED_LLM_MODEL_ID,
      state: "explicit",
      preferredAvailable: false,
    });
    globalThis.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "tok_explicit");
    const provider = await resolveAgentProvider(`credits::${resolved.modelId}`);
    expect(provider.config).toMatchObject({
      model: VOO_CLOUD_PREFERRED_LLM_MODEL_ID,
      baseUrl: "https://voo.run/v1/ai/openai/v1",
    });
  });

  it("writes 6.3 when the account defaults run with an offering catalog", async () => {
    await applyAccountCloudDefaults({
      force: true,
      availableModelIds: ["voo-trial", VOO_CLOUD_PREFERRED_LLM_MODEL_ID],
    });
    expect(getSetting(AGENT_SETTING.MODEL)).toBe(
      `credits::${VOO_CLOUD_PREFERRED_LLM_MODEL_ID}`,
    );
    expect(getSetting(AGENT_SETTING.LLM_MODEL_ID)).toBe(
      VOO_CLOUD_PREFERRED_LLM_MODEL_ID,
    );
    expect(getSetting(AGENT_SETTING.IMAGE_MODEL_ID)).toBe(
      VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID,
    );
  });

  it("writes the existing default when the catalog does not offer 6.3", async () => {
    setSetting(AGENT_SETTING.MODEL, VOO_CLOUD_DEFAULT_AGENT_MODEL);
    setSetting(AGENT_SETTING.MODEL_BY_BOT, {});
    await applyAccountCloudDefaults({
      force: true,
      availableModelIds: ["voo-trial"],
    });
    expect(getSetting(AGENT_SETTING.MODEL)).toBe(VOO_CLOUD_DEFAULT_AGENT_MODEL);
    expect(getSetting(AGENT_SETTING.LLM_MODEL_ID)).toBe("voo-trial");
  });

  it("keeps a stored explicit 6.3 even when forced and unavailable", async () => {
    setSetting(AGENT_SETTING.MODEL_BY_BOT, {});
    setSetting(
      AGENT_SETTING.MODEL,
      `credits::${VOO_CLOUD_PREFERRED_LLM_MODEL_ID}`,
    );
    await applyAccountCloudDefaults({
      force: true,
      availableModelIds: ["voo-trial"],
    });
    expect(getSetting(AGENT_SETTING.MODEL)).toBe(
      `credits::${VOO_CLOUD_PREFERRED_LLM_MODEL_ID}`,
    );
  });
});

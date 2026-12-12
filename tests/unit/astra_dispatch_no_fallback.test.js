import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The last hop before a run: what the Cloud and Codex routes actually send.
 *
 * These pin the no-fallback rule at dispatch, not only in the preference
 * helpers: an explicit 6.3 choice is never rerouted to the trial or another
 * model, and a missing credential fails instead of quietly using the trial.
 */

const fakeBridge = {
  isOpen: () => true,
  advance: vi.fn(async () => ({ ok: true, text: "OK", done: true })),
  cancel: vi.fn(async () => {}),
  onText: vi.fn(() => () => {}),
};

vi.mock("../../src/canvas/components/agent-panel/local_cli_bridge.js", () => ({
  ensureLocalCliBridge: async () => fakeBridge,
  cliTransport: () => "runnable",
}));

import { resolveAgentProvider } from "../../src/canvas/agent/agent_provider.js";
import { streamCodexCompletion } from "../../src/canvas/components/agent-panel/codex_transport.js";
import {
  VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID,
  VOO_CLOUD_DEFAULT_VIDEO_MODEL_ID,
  VOO_CLOUD_PREFERRED_LLM_MODEL_ID,
} from "../../src/canvas/components/onboarding/account_defaults.js";
import { PREFERRED_CODEX_MODEL } from "../../src/shared/agent-defaults.js";
import { AUTH_TOKEN_STORAGE_KEY } from "../../src/shared/auth_storage_keys.js";
import { SUPPORTED_CLOUD_MODEL_IDS } from "../../src/shared/cloud_models_catalog.js";
import { GOOGLE_IMAGE_MODELS } from "../../src/shared/providers/provider_google_adapter.js";
import { ARK_VIDEO_MODELS } from "../../src/shared/providers/provider_ark_adapter.js";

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
  fakeBridge.advance.mockClear();
});

describe("Cloud dispatch keeps an explicit 6.3 choice", () => {
  it("routes 6.3 to the OpenAI gateway instead of the trial", async () => {
    globalThis.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "tok_dispatch");
    const { config } = await resolveAgentProvider(
      `credits::${VOO_CLOUD_PREFERRED_LLM_MODEL_ID}`,
    );
    expect(config.model).toBe(VOO_CLOUD_PREFERRED_LLM_MODEL_ID);
    expect(config.baseUrl).toBe("https://voo.run/v1/ai/openai/v1");
    expect(config.baseUrl).not.toContain("/opencode");
  });

  it("fails without a credential rather than falling back to the trial", async () => {
    await expect(
      resolveAgentProvider(`credits::${VOO_CLOUD_PREFERRED_LLM_MODEL_ID}`),
    ).rejects.toMatchObject({ code: "notSignedIn" });
    const trial = await resolveAgentProvider("voo-trial");
    expect(trial.config.model).toBe("voo-trial");
  });

  it("preserves an explicit older Astra choice", async () => {
    globalThis.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "tok_dispatch");
    const { config } = await resolveAgentProvider("credits::gpt-6.2-astra");
    expect(config.model).toBe("gpt-6.2-astra");
  });
});

describe("Codex dispatch keeps the exact model id", () => {
  async function drain(model) {
    for await (const _chunk of streamCodexCompletion({
      model,
      messages: [{ role: "user", content: "hi" }],
      tools: [],
    })) {
      // drain
    }
  }

  it("sends 6.3 to the CLI bridge unchanged when it was chosen", async () => {
    await drain(`codex:${PREFERRED_CODEX_MODEL}`);
    expect(fakeBridge.advance).toHaveBeenCalledTimes(1);
    expect(fakeBridge.advance.mock.calls[0][0]).toMatchObject({
      cliId: "codex",
      model: PREFERRED_CODEX_MODEL,
    });
  });

  it("does not upgrade an explicit older Astra choice to 6.3", async () => {
    await drain("codex:gpt-6.2-astra");
    expect(fakeBridge.advance.mock.calls[0][0].model).toBe("gpt-6.2-astra");
  });
});

describe("Cloud media defaults are real catalog entries", () => {
  it("names an image model the Gemini adapter and cloud catalog list", () => {
    expect(VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID).toBe("gemini-nano-banana-3");
    expect(GOOGLE_IMAGE_MODELS).toContain(VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID);
    expect(SUPPORTED_CLOUD_MODEL_IDS.has(VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID)).toBe(
      true,
    );
  });

  it("names a video model the Ark adapter and cloud catalog list", () => {
    expect(VOO_CLOUD_DEFAULT_VIDEO_MODEL_ID).toBe("doubao-seedance-2-5-260628");
    expect(ARK_VIDEO_MODELS).toContain(VOO_CLOUD_DEFAULT_VIDEO_MODEL_ID);
    expect(SUPPORTED_CLOUD_MODEL_IDS.has(VOO_CLOUD_DEFAULT_VIDEO_MODEL_ID)).toBe(
      true,
    );
  });
});

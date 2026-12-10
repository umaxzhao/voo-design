import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  VOO_CLOUD_DEFAULT_AGENT_MODEL,
  VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID,
  VOO_CLOUD_DEFAULT_LLM_MODEL_ID,
  VOO_CLOUD_DEFAULT_VIDEO_MODEL_ID,
  accountCloudRoutes,
  applyAccountCloudDefaults,
} from "../../src/canvas/components/onboarding/account_defaults.js";
import { AGENT_SETTING } from "../../src/canvas/agent/agent-settings.js";
import { resolveAgentProvider } from "../../src/canvas/agent/agent_provider.js";
import {
  buildVertexChatBody,
  streamGoogleVertexChatTurn,
} from "../../src/canvas/agent/google_vertex_chat_stream.js";
import { AUTH_TOKEN_STORAGE_KEY } from "../../src/shared/auth_storage_keys.js";
import { DEFAULT_PROVIDER_ID, PROVIDER_ID, API_MEDIA_TYPE } from "../../src/shared/providers.js";
import { submitRegisteredProviderJob } from "../../src/shared/providers/provider_registry.js";
import { MODEL_ROUTES_KEY, MODEL_ROUTE_ID } from "../../src/shared/model-routes.js";
import { isSupportedCloudModel } from "../../src/shared/cloud_models_catalog.js";
import { getSetting, setSetting } from "../../src/shared/settings.js";

function installMemoryStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  return store;
}

describe("VOO Cloud login defaults", () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it("sets Test Model (LLM), GPT Image (OpenAI), and Volcengine Seedance 2.5 (Ark) on login", async () => {
    await applyAccountCloudDefaults();

    expect(getSetting(AGENT_SETTING.MODEL)).toBe(VOO_CLOUD_DEFAULT_AGENT_MODEL);
    expect(getSetting(AGENT_SETTING.MODEL)).toBe("credits::voo-trial");
    expect(getSetting(AGENT_SETTING.LLM_PROVIDER_ID)).toBe(PROVIDER_ID.CREDITS);
    expect(getSetting(AGENT_SETTING.LLM_MODEL_ID)).toBe(VOO_CLOUD_DEFAULT_LLM_MODEL_ID);
    expect(getSetting("voo.agent.llmProvider")).toBe("voo-cloud");

    expect(getSetting(AGENT_SETTING.IMAGE_PROVIDER_ID)).toBe(PROVIDER_ID.OPENAI);
    expect(getSetting(AGENT_SETTING.IMAGE_MODEL_ID)).toBe(VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID);
    expect(getSetting(AGENT_SETTING.VIDEO_PROVIDER_ID)).toBe(PROVIDER_ID.VOLCENGINE);
    expect(getSetting(AGENT_SETTING.VIDEO_MODEL_ID)).toBe(VOO_CLOUD_DEFAULT_VIDEO_MODEL_ID);

    const routes = getSetting(MODEL_ROUTES_KEY);
    expect(routes[MODEL_ROUTE_ID.IMAGE_GENERATION]).toEqual({
      providerId: PROVIDER_ID.OPENAI,
      modelId: "gpt-image-2.5-sunburst",
    });
    expect(routes[MODEL_ROUTE_ID.VIDEO_GENERATION]).toEqual({
      providerId: PROVIDER_ID.VOLCENGINE,
      modelId: "doubao-seedance-2-5-260628",
    });
  });

  it("preserves explicit custom cloud provider selections", async () => {
    setSetting(AGENT_SETTING.MODEL, "deepseek::deepseek-v4-pro");
    setSetting(AGENT_SETTING.IMAGE_PROVIDER_ID, PROVIDER_ID.OPENAI);
    setSetting(AGENT_SETTING.IMAGE_MODEL_ID, "gpt-image-1.5");
    setSetting(AGENT_SETTING.VIDEO_PROVIDER_ID, PROVIDER_ID.VOLCENGINE);
    setSetting(AGENT_SETTING.VIDEO_MODEL_ID, "doubao-seedance-2-0-260128");

    await applyAccountCloudDefaults();

    expect(getSetting(AGENT_SETTING.MODEL)).toBe("deepseek::deepseek-v4-pro");
    expect(getSetting(AGENT_SETTING.IMAGE_PROVIDER_ID)).toBe(PROVIDER_ID.OPENAI);
    expect(getSetting(AGENT_SETTING.VIDEO_PROVIDER_ID)).toBe(PROVIDER_ID.VOLCENGINE);
  });

  it("maps local model routes onto VOO Cloud defaults", () => {
    const routes = accountCloudRoutes({
      [MODEL_ROUTE_ID.IMAGE_GENERATION]: { providerId: PROVIDER_ID.LOCAL, modelId: "qwen-image" },
      [MODEL_ROUTE_ID.VIDEO_GENERATION]: { providerId: PROVIDER_ID.LOCAL, modelId: "ltx-video" },
    });
    expect(routes[MODEL_ROUTE_ID.IMAGE_GENERATION].modelId).toBe("gpt-image-2.5-sunburst");
    expect(routes[MODEL_ROUTE_ID.VIDEO_GENERATION].modelId).toBe("doubao-seedance-2-5-260628");
  });
});

describe("VOO Cloud Vertex AI agent provider", () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it("resolves credits::gemini-4-neon to streamGoogleVertexChatTurn when signed in", async () => {
    globalThis.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "tok_test_123");
    const resolved = await resolveAgentProvider("credits::gemini-4-neon");
    expect(resolved.streamStep).toBe(streamGoogleVertexChatTurn);
    expect(resolved.config.model).toBe("gemini-4-neon");
    expect(resolved.config.apiKey).toBe("tok_test_123");
    expect(resolved.config.baseUrl).toBe("https://voo.run/v1/ai/google");
  });

  it("throws notSignedIn when credits::gemini-4-neon is resolved without a token", async () => {
    await expect(resolveAgentProvider("credits::gemini-4-neon")).rejects.toMatchObject({
      code: "notSignedIn",
    });
  });

  it("resolves the anonymous Test Model without a sign-in token", async () => {
    const resolved = await resolveAgentProvider("credits::voo-trial");
    expect(resolved.config).toMatchObject({
      apiKey: "voo-trial",
      baseUrl: "https://voo.run/v1/ai/opencode",
      model: "voo-trial",
    });
    expect(isSupportedCloudModel({ id: "voo-trial", kind: "text", upstream: "opencode" })).toBe(
      true,
    );
  });

  it("requires sign-in for SubQ and routes it separately from the OpenCode trial", async () => {
    const selection = "credits::subq-savant-latest";
    await expect(resolveAgentProvider(selection)).rejects.toMatchObject({ code: "notSignedIn" });
    globalThis.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "tok_test_subq");
    expect((await resolveAgentProvider(selection)).config).toMatchObject({
      apiKey: "tok_test_subq",
      baseUrl: "https://voo.run/v1/ai/subq/v1",
      model: "subq-savant-latest",
    });
    expect(isSupportedCloudModel({ id: "subq-savant-latest", upstream: "subq" })).toBe(true);
    expect(isSupportedCloudModel({ id: "subq-savant-latest", upstream: "opencode" })).toBe(false);
  });

  it("resolves credits::gpt-6-luna to VOO Cloud OpenAI gateway and accepts it in cloud catalog", async () => {
    globalThis.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "tok_test_openai");
    const resolved = await resolveAgentProvider("credits::gpt-6-luna");
    expect(resolved.config.model).toBe("gpt-6-luna");
    expect(resolved.config.apiKey).toBe("tok_test_openai");
    expect(resolved.config.baseUrl).toBe("https://voo.run/v1/ai/openai/v1");
    expect(resolved.config.protocol).toBe("openai-responses");
    expect(
      isSupportedCloudModel({ id: "gpt-6-luna", kind: "text", upstream: "openai" }),
    ).toBe(true);
  });

  it.each([
    ["claude-fable-5-2", "corecode/v1"],
    ["gpt-6.2-sol", "openai/v1"],
    ["gpt-6.2-astra", "openai/v1"],
    ["deepseek-v4.1-flash-1017", "dashscope/compatible-mode/v1"],
    ["MiniMax/MiniMax-M4", "dashscope/compatible-mode/v1"],
    ["doubao-seed-2-1-pro-260915", "ark/api/v3"],
  ])("routes paid model %s through %s", async (model, route) => {
    globalThis.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "test-voo-session");
    const resolved = await resolveAgentProvider(`credits::${model}`);
    expect(resolved.config).toMatchObject({
      apiKey: "test-voo-session",
      baseUrl: `https://voo.run/v1/ai/${route}`,
      model,
    });
  });

  it("converts Codex tool turns and streams Responses text and function calls", async () => {
    globalThis.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "test-voo-session");
    const { config, streamStep } = await resolveAgentProvider("credits::gpt-6.2-astra");
    const fetchMock = vi.fn(async () => new Response([
      { type: "response.output_text.delta", delta: "Done" },
      { type: "response.output_item.done", output_index: 2, item: {
        type: "function_call", call_id: "call_new", name: "read", arguments: "{}",
      } },
      { type: "response.completed" },
    ].map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const result = await streamStep({
        config,
        messages: [
          { role: "user", content: "Read the canvas" },
          { role: "assistant", tool_calls: [{ id: "call_old", function: { name: "read", arguments: "{}" } }] },
          { role: "tool", tool_call_id: "call_old", content: "Ready" },
        ],
        tools: [{ type: "function", function: { name: "read", parameters: { type: "object" } } }],
      });
      expect(result).toEqual({ text: "Done", toolCalls: [{ id: "call_new", name: "read", arguments: "{}" }] });
      const [[url, request]] = fetchMock.mock.calls;
      expect(url).toBe("https://voo.run/v1/ai/openai/v1/responses");
      expect(JSON.parse(request.body)).toMatchObject({
        store: false,
        input: [
          { role: "user", content: "Read the canvas" },
          { type: "function_call", call_id: "call_old" },
          { type: "function_call_output", call_id: "call_old", output: "Ready" },
        ],
        tools: [{ type: "function", name: "read", strict: false }],
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("converts OpenAI chat messages and tools into Vertex AI payload and streams SSE", async () => {
    const body = buildVertexChatBody(
      [
        { role: "system", content: "You are a designer." },
        { role: "user", content: "Create a card" },
      ],
      [
        {
          type: "function",
          function: {
            name: "create_frame",
            description: "Creates a frame",
            parameters: {
              type: "object",
              additionalProperties: false,
              properties: { width: { type: "number" } },
            },
          },
        },
      ],
    );
    expect(body.systemInstruction.parts[0].text).toBe("You are a designer.");
    expect(body.tools[0].functionDeclarations[0].parameters.additionalProperties).toBeUndefined();

    const sse = [
      'data: {"candidates":[{"content":{"parts":[{"text":"Internal reasoning","thought":true},{"text":"Hello "}]}}]}\n\n',
      'data: {"candidates":[{"content":{"parts":[{"text":"Neon"},{"functionCall":{"name":"create_frame","args":{"width":320}}}]}}]}\n\n',
    ].join("");
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(sse));
        controller.close();
      },
    });
    const fetchMock = vi.fn(async () => new Response(stream, { status: 200 }));
    const origFetch = globalThis.fetch;
    globalThis.fetch = fetchMock;
    try {
      const updates = [];
      const result = await streamGoogleVertexChatTurn({
        config: { apiKey: "tok_test", baseUrl: "https://voo.run/v1/ai/google", model: "gemini-4-neon" },
        messages: [{ role: "user", content: "hi" }],
        tools: [],
        onText: (t) => updates.push(t),
      });
      expect(fetchMock).toHaveBeenCalledWith(
        "https://voo.run/v1/ai/google/v1/publishers/google/models/gemini-4-neon:streamGenerateContent?alt=sse",
        expect.objectContaining({ method: "POST" }),
      );
      expect(result.text).toBe("Hello Neon");
      expect(updates).toEqual(["Hello ", "Hello Neon"]);
      expect(result.toolCalls).toEqual([
        { id: "vertex_call_1", name: "create_frame", arguments: '{"width":320}' },
      ]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("parses 402 insufficientCredits into a structured error with balance and required amounts", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: "insufficientCredits", balance: 0, required: 143 }),
          { status: 402, headers: { "Content-Type": "application/json" } },
        ),
    );
    try {
      await expect(
        streamGoogleVertexChatTurn({
          config: { apiKey: "tok_test", baseUrl: "https://voo.run/v1/ai/google", model: "gemini-4-neon" },
          messages: [{ role: "user", content: "hi" }],
          tools: [],
        }),
      ).rejects.toMatchObject({
        code: "insufficientCredits",
        status: 402,
        balance: 0,
        required: 143,
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe("VOO Cloud media provider registry routing", () => {
  beforeEach(() => {
    installMemoryStorage();
    globalThis.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "tok_media_test");
  });

  it("submits OpenAI gpt-image-2.5-sunburst via VOO Cloud credits with output_format png", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: [{ b64_json: "iVBORw0KGgo=" }],
          output_format: "png",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const origFetch = globalThis.fetch;
    globalThis.fetch = fetchMock;
    try {
      const result = await submitRegisteredProviderJob({
        providerId: PROVIDER_ID.OPENAI,
        mediaType: API_MEDIA_TYPE.IMAGE,
        request: { model: "gpt-image-2.5-sunburst", prompt: "a minimalist poster" },
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://voo.run/v1/ai/openai/v1/images/generations");
      expect(init.headers.Authorization).toBe("Bearer tok_media_test");
      const sentBody = JSON.parse(init.body);
      expect(sentBody.model).toBe("gpt-image-2.5-sunburst");
      expect(sentBody.output_format).toBe("png");
      expect(result.urls).toEqual(["data:image/png;base64,iVBORw0KGgo="]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("submits Volcengine Seedance 2.5 video via VOO Cloud credits Ark gateway", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ id: "cgt-20260628-test", status: "queued" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const origFetch = globalThis.fetch;
    globalThis.fetch = fetchMock;
    try {
      const result = await submitRegisteredProviderJob({
        providerId: PROVIDER_ID.VOLCENGINE,
        mediaType: API_MEDIA_TYPE.VIDEO,
        request: { model: "doubao-seedance-2-5-260628", prompt: "camera pan over mountains" },
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://voo.run/v1/ai/ark/api/v3/contents/generations/tasks");
      expect(init.headers.Authorization).toBe("Bearer tok_media_test");
      expect(result.taskId).toBe("ark:cgt-20260628-test");
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

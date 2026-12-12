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
  normalizeVertexSchema,
  preflightVertexTools,
  streamGoogleVertexChatTurn,
} from "../../src/canvas/agent/google_vertex_chat_stream.js";
import { AUTH_TOKEN_STORAGE_KEY } from "../../src/shared/auth_storage_keys.js";
import { DEFAULT_PROVIDER_ID, PROVIDER_ID, API_MEDIA_TYPE } from "../../src/shared/providers.js";
import { submitRegisteredProviderJob } from "../../src/shared/providers/provider_registry.js";
import { authorize } from "../../src/shared/providers/video_submit_guard.js";
import { MODEL_ROUTES_KEY, MODEL_ROUTE_ID } from "../../src/shared/model-routes.js";
import { isSupportedCloudModel } from "../../src/shared/cloud_models_catalog.js";
import { CANVAS_TOOL_SCHEMAS } from "../../src/canvas/agent/canvas_tools.js";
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

  it("sets Test Model (LLM), Gemini Nano Banana 3 (Gemini), and Volcengine Seedance 2.5 (Ark) on login", async () => {
    await applyAccountCloudDefaults();

    expect(getSetting(AGENT_SETTING.MODEL)).toBe(VOO_CLOUD_DEFAULT_AGENT_MODEL);
    expect(getSetting(AGENT_SETTING.MODEL)).toBe("credits::voo-trial");
    expect(getSetting(AGENT_SETTING.LLM_PROVIDER_ID)).toBe(PROVIDER_ID.CREDITS);
    expect(getSetting(AGENT_SETTING.LLM_MODEL_ID)).toBe(VOO_CLOUD_DEFAULT_LLM_MODEL_ID);
    expect(getSetting("voo.agent.llmProvider")).toBe("voo-cloud");

    expect(getSetting(AGENT_SETTING.IMAGE_PROVIDER_ID)).toBe(PROVIDER_ID.GEMINI);
    expect(getSetting(AGENT_SETTING.IMAGE_MODEL_ID)).toBe(VOO_CLOUD_DEFAULT_IMAGE_MODEL_ID);
    expect(getSetting(AGENT_SETTING.IMAGE_MODEL_ID)).toBe("gemini-nano-banana-3");
    expect(getSetting(AGENT_SETTING.VIDEO_PROVIDER_ID)).toBe(PROVIDER_ID.VOLCENGINE);
    expect(getSetting(AGENT_SETTING.VIDEO_MODEL_ID)).toBe(VOO_CLOUD_DEFAULT_VIDEO_MODEL_ID);

    const routes = getSetting(MODEL_ROUTES_KEY);
    expect(routes[MODEL_ROUTE_ID.IMAGE_GENERATION]).toEqual({
      providerId: PROVIDER_ID.GEMINI,
      modelId: "gemini-nano-banana-3",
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
    expect(routes[MODEL_ROUTE_ID.IMAGE_GENERATION].modelId).toBe("gemini-nano-banana-3");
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

  it.each(["credits::voo-trial", "voo-trial"])("resolves anonymous %s without a sign-in token", async (modelId) => {
    const resolved = await resolveAgentProvider(modelId);
    expect(resolved.config).toMatchObject({
      apiKey: "voo-trial",
      baseUrl: "https://voo.run/v1/ai/opencode",
      model: "voo-trial",
    });
    expect(isSupportedCloudModel({ id: "voo-trial", kind: "text", upstream: "opencode" })).toBe(
      true,
    );
  });

  it("resolves credits::gpt-6-luna to VOO Cloud OpenAI gateway and accepts it in cloud catalog", async () => {
    globalThis.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "tok_test_openai");
    const resolved = await resolveAgentProvider("credits::gpt-6-luna");
    expect(resolved.config.model).toBe("gpt-6-luna");
    expect(resolved.config.apiKey).toBe("tok_test_openai");
    expect(resolved.config.baseUrl).toBe("https://voo.run/v1/ai/openai/v1");
    expect(
      isSupportedCloudModel({ id: "gpt-6-luna", kind: "text", upstream: "openai" }),
    ).toBe(true);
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

  it("normalizes Gemini tool schemas: unions, type arrays, $defs and empty required", () => {
    const body = buildVertexChatBody(
      [],
      [
        {
          type: "function",
          function: {
            name: "layout_page",
            parameters: {
              type: "object",
              $schema: "https://json-schema.org/draft/2020-12/schema",
              additionalProperties: false,
              required: [],
              properties: {
                nodes: { type: "array", items: { $ref: "#/$defs/node" } },
                mode: { anyOf: [{ type: "string", enum: ["grid", "free"] }, { type: "null" }] },
                count: { type: ["number", "null"] },
                label: { type: ["string", "null"], description: "Optional label" },
              },
              $defs: {
                node: {
                  type: "object",
                  properties: { id: { type: "string" } },
                  required: ["id"],
                  additionalProperties: false,
                },
              },
            },
          },
        },
      ],
    );
    const parameters = body.tools[0].functionDeclarations[0].parameters;
    expect(parameters.$schema).toBeUndefined();
    expect(parameters.additionalProperties).toBeUndefined();
    expect(parameters.required).toBeUndefined();
    expect(parameters.$defs).toBeUndefined();
    expect(parameters.properties.nodes.items.properties.id.type).toBe("string");
    expect(parameters.properties.nodes.items.additionalProperties).toBeUndefined();
    expect(parameters.properties.mode.type).toBe("string");
    expect(parameters.properties.mode.nullable).toBe(true);
    expect(parameters.properties.mode.anyOf).toBeUndefined();
    expect(parameters.properties.count.type).toBe("number");
    expect(parameters.properties.count.nullable).toBe(true);
    expect(parameters.properties.label.type).toBe("string");
    expect(parameters.properties.label.description).toBe("Optional label");
    expect(preflightVertexTools(body.tools)).toEqual({ ok: true, issues: [] });
  });

  it("normalizes the real agent tool set into Gemini-valid declarations", () => {
    const body = buildVertexChatBody([], CANVAS_TOOL_SCHEMAS);
    const declarations = body.tools[0].functionDeclarations;
    expect(declarations.length).toBe(CANVAS_TOOL_SCHEMAS.length);
    expect(preflightVertexTools(body.tools)).toEqual({ ok: true, issues: [] });
    for (const declaration of declarations) {
      expect(Array.isArray(declaration.parameters.type)).toBe(false);
      expect(declaration.parameters.anyOf).toBeUndefined();
    }
  });

  it("reports unsupported Gemini schema keywords with a readable path", () => {
    const result = preflightVertexTools([
      {
        function: {
          name: "broken",
          parameters: {
            type: "object",
            required: [],
            properties: { tone: { anyOf: [{ type: "string" }, { type: "number" }] } },
          },
        },
      },
    ]);
    expect(result.ok).toBe(false);
    const messages = result.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n");
    expect(messages).toContain("tools[0].function_declarations[0].parameters.properties.tone");
    expect(messages).toContain("anyOf is not supported");
    expect(messages).toContain("required must not be empty");
  });

  it("sends Gemini a normalized tool schema on the wire", async () => {
    const sse = 'data: {"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}\n\n';
    const fetchMock = vi.fn(async () => new Response(sse, { status: 200 }));
    const origFetch = globalThis.fetch;
    globalThis.fetch = fetchMock;
    try {
      await streamGoogleVertexChatTurn({
        config: { apiKey: "tok_test", baseUrl: "https://voo.run/v1/ai/google", model: "gemini-4-neon" },
        messages: [{ role: "user", content: "hi" }],
        tools: [
          {
            type: "function",
            function: {
              name: "tone_picker",
              parameters: {
                type: "object",
                required: [],
                properties: {
                  tone: { anyOf: [{ type: "string", enum: ["warm", "cool"] }, { type: "null" }] },
                  size: { type: ["number", "null"] },
                },
              },
            },
          },
        ],
      });
      const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
      const parameters = sent.tools[0].functionDeclarations[0].parameters;
      expect(parameters.properties.tone.anyOf).toBeUndefined();
      expect(parameters.properties.tone.type).toBe("string");
      expect(parameters.properties.tone.enum).toEqual(["warm", "cool"]);
      expect(parameters.properties.size.type).toBe("number");
      expect(parameters.required).toBeUndefined();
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
      const request = { model: "doubao-seedance-2-5-260628", prompt: "camera pan over mountains" };
      // A video submit always presents a live single-use authorization.
      const { authorizationId } = authorize({
        boardId: "board-1",
        shotId: "shot-1",
        versionHash: "v1",
        mode: "video_model",
        amount: 1,
        currency: "credits",
        approval: {
          shotId: "shot-1",
          versionHash: "v1",
          mode: "video_model",
          quote: { currency: "credits" },
          approvedAt: 1,
        },
        providerId: PROVIDER_ID.VOLCENGINE,
        modelId: request.model,
        request,
      });
      const result = await submitRegisteredProviderJob({
        providerId: PROVIDER_ID.VOLCENGINE,
        mediaType: API_MEDIA_TYPE.VIDEO,
        request,
        authorizationId,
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

  it("submits Gemini Nano Banana 3 image via the VOO Cloud Google gateway", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { inlineData: { mimeType: "image/png", data: "iVBORw0KGgo=" } },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const origFetch = globalThis.fetch;
    globalThis.fetch = fetchMock;
    try {
      const result = await submitRegisteredProviderJob({
        providerId: PROVIDER_ID.GEMINI,
        mediaType: API_MEDIA_TYPE.IMAGE,
        request: { model: "gemini-nano-banana-3", prompt: "a quiet poster" },
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        "https://voo.run/v1/ai/google/v1/publishers/google/models/gemini-nano-banana-3:generateContent",
      );
      expect(init.headers.Authorization).toBe("Bearer tok_media_test");
      const sentBody = JSON.parse(init.body);
      expect(sentBody.contents[0].parts[0].text).toBe("a quiet poster");
      expect(result.urls).toEqual(["data:image/png;base64,iVBORw0KGgo="]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("routes the same image through the 302 cloud gateway as a Google image job", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { inlineData: { mimeType: "image/png", data: "iVBORw0KGgo=" } },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const origFetch = globalThis.fetch;
    globalThis.fetch = fetchMock;
    try {
      await submitRegisteredProviderJob({
        providerId: DEFAULT_PROVIDER_ID,
        mediaType: API_MEDIA_TYPE.IMAGE,
        request: { model: "gemini-nano-banana-3", prompt: "a quiet poster" },
      });
      const [url] = fetchMock.mock.calls[0];
      expect(url).toBe(
        "https://voo.run/v1/ai/google/v1/publishers/google/models/gemini-nano-banana-3:generateContent",
      );
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("keeps saved media choices when the defaults are applied again", async () => {
    await applyAccountCloudDefaults();
    setSetting(AGENT_SETTING.IMAGE_PROVIDER_ID, PROVIDER_ID.OPENAI);
    setSetting(AGENT_SETTING.IMAGE_MODEL_ID, "gpt-image-1.5");
    setSetting(AGENT_SETTING.VIDEO_MODEL_ID, "doubao-seedance-2-0-260128");
    await applyAccountCloudDefaults();
    expect(getSetting(AGENT_SETTING.IMAGE_PROVIDER_ID)).toBe(PROVIDER_ID.OPENAI);
    expect(getSetting(AGENT_SETTING.IMAGE_MODEL_ID)).toBe("gpt-image-1.5");
    expect(getSetting(AGENT_SETTING.VIDEO_MODEL_ID)).toBe("doubao-seedance-2-0-260128");
  });
});

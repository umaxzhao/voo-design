import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { requestUnlimitedSvg } from "../../src/canvas/agent/unlimited-svg-client.js";
import { CUSTOM_PROVIDERS_KEY } from "../../src/shared/custom_providers.js";
import { setSetting } from "../../src/shared/settings.js";
import { PROVIDER_MODELS_KEY } from "../../src/shared/provider_models.js";
import { saveLocalUnlimitedSvg, removeLocalUnlimitedSvg } from "../../src/shared/unlimited-svg-local.js";

const png = "data:image/png;base64,dGVzdA==";
const svg = '<svg viewBox="0 0 2048 2048"><path d="M0 0L2 2"/></svg>';
const bitmap = { width: 3, height: 2, data: new Uint8ClampedArray(24) };
const provider = { id: "custom:svg", protocol: "openai", models: [{ id: "Unlimited-SVG" }], defaultBaseUrl: "http://127.0.0.1:10000" };
const contexts = [];
let fetchMock;

function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
}
function configure(providers) {
  localStorage.setItem(CUSTOM_PROVIDERS_KEY, JSON.stringify(providers));
}
function sse(choices) {
  const data = choices.map(choice => "data: " + JSON.stringify({ choices: [choice] })).join("\n\n");
  return new Response(data + "\n\ndata: [DONE]", { headers: { "Content-Type": "text/event-stream" } });
}

beforeEach(async () => {
  vi.stubGlobal("localStorage", storage());
  vi.stubGlobal("sessionStorage", storage());
  await setSetting("agent.model", null);
  await setSetting(PROVIDER_MODELS_KEY, null);
  contexts.length = 0;
  vi.stubGlobal("document", { createElement: () => {
    const context = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: vi.fn(), fillRect: vi.fn(), drawImage: vi.fn() };
    const canvas = { getContext: () => context, toDataURL: vi.fn(() => png) };
    contexts.push({ canvas, context });
    return canvas;
  } });
  vi.stubGlobal("DOMParser", class {
    parseFromString(text) {
      return { documentElement: { localName: text === svg ? "svg" : "parsererror", getElementsByTagName: () => [] } };
    }
  });
  fetchMock = vi.fn(async () => sse([{ delta: { content: "Result:\n" + svg.slice(0, 8) } },
    { delta: { content: svg.slice(8) }, finish_reason: "stop" }]));
  vi.stubGlobal("fetch", fetchMock);
  configure([provider]);
});
afterEach(() => vi.unstubAllGlobals());

it("prefers the configured local endpoint, and restores custom routing after removal", async () => {
  await saveLocalUnlimitedSvg({ baseUrl: "http://localhost:3030", apiKey: "local-token", model: "baidu/Unlimited-SVG" });
  await requestUnlimitedSvg(bitmap);
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe("http://localhost:3030/v1/chat/completions");
  expect(options.headers.Authorization).toBe("Bearer local-token");
  expect(JSON.parse(options.body).model).toBe("baidu/Unlimited-SVG");
  await removeLocalUnlimitedSvg();
  await requestUnlimitedSvg(bitmap);
  expect(fetchMock.mock.calls[1][0]).toBe("http://127.0.0.1:10000/v1/chat/completions");
  expect(fetchMock.mock.calls[1][1].headers).not.toHaveProperty("Authorization");
});

it("sends one centered 2048 PNG, with white compositing and the vLLM generation contract", async () => {
  const result = await requestUnlimitedSvg(bitmap);
  expect(result).toEqual({ svg, contentBox: { x: 0, y: 342 / 2048, width: 1, height: 1365 / 2048 } });
  const [{ context: source, canvas }, { context: pad, canvas: square }] = contexts;
  expect(source.putImageData.mock.calls[0][0].data).toEqual(bitmap.data);
  expect(source).toMatchObject({ globalCompositeOperation: "destination-over", fillStyle: "#ffffff" });
  expect(source.fillRect).toHaveBeenCalledWith(0, 0, 3, 2);
  expect(square).toMatchObject({ width: 2048, height: 2048 });
  expect(pad.fillStyle).toBe("#7f7f7f");
  expect(pad.drawImage).toHaveBeenCalledWith(canvas, 0, 342, 2048, 1365);
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe("http://127.0.0.1:10000/v1/chat/completions");
  expect(options).toMatchObject({ method: "POST", credentials: "omit", redirect: "error", headers: { "Content-Type": "application/json" } });
  expect(options.headers).not.toHaveProperty("Authorization");
  expect(JSON.parse(options.body)).toEqual({ model: "Unlimited-SVG", stream: true, temperature: 0, top_p: 1, top_k: 0, repetition_penalty: 1, max_tokens: 30000,
    messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: png } }, { type: "text", text: "<image> SVG:" }] }] });
});

it("uses only the selected custom endpoint and its own credentials when providers overlap", async () => {
  const id = "custom:other", model = "baidu/Unlimited-SVG";
  configure([provider, { ...provider, id, defaultBaseUrl: "https://fixture.test:443/", models: [] }]);
  await setSetting(PROVIDER_MODELS_KEY, { [id]: { text: [{ id: model }] } });
  await expect(requestUnlimitedSvg(bitmap)).rejects.toMatchObject({ code: "unlimitedSvgProviderAmbiguous" });
  expect(fetchMock).not.toHaveBeenCalled();
  await setSetting("agent.model", "api:" + encodeURIComponent(id) + ":" + encodeURIComponent(model));
  sessionStorage.setItem("ciw.provider." + id + ".session", JSON.stringify({ apiKey: "session-fixture", baseUrl: "https://fixture.test/v1" }));
  localStorage.setItem("ciw.provider." + id + ".local", JSON.stringify({ apiKey: "local-fixture", baseUrl: "https://unused.test" }));
  await requestUnlimitedSvg(bitmap);
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe("https://fixture.test/v1/chat/completions");
  expect(options.headers.Authorization).toBe("Bearer session-fixture");
  expect(JSON.parse(options.body).model).toBe(model);
});

it.each(["https://old.test/v1", "https://new.test/other/v1", undefined])(
  "requires the saved key to be bound to the configured endpoint (%s)", async savedUrl => {
    configure([{ ...provider, defaultBaseUrl: "https://new.test/tenant/v1/" }]);
    const key = "ciw.provider." + provider.id + ".local";
    localStorage.setItem(key, JSON.stringify({ apiKey: "old-fixture", baseUrl: savedUrl }));
    await expect(requestUnlimitedSvg(bitmap)).rejects.toMatchObject({ code: "unlimitedSvgProviderEndpointMismatch" });
    expect(contexts).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
    localStorage.removeItem(key);
    await requestUnlimitedSvg(bitmap);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("https://new.test/tenant/v1/chat/completions");
    expect(options.headers).not.toHaveProperty("Authorization");
  },
);

it("matches the reference padding when odd pixel margins put a portrait exactly on a half pixel", async () => {
  const result = await requestUnlimitedSvg({ width: 3, height: 2048, data: new Uint8ClampedArray(3 * 2048 * 4) });
  expect(result.contentBox).toEqual({ x: 1022 / 2048, y: 0, width: 3 / 2048, height: 1 });
});

it("ignores built-ins, other protocols and similar model names without sending pixels", async () => {
  configure([{ ...provider, id: "openai" }, { ...provider, protocol: "dashscope" },
    { ...provider, models: [{ id: "other/Unlimited-SVG", label: "Unlimited-SVG" }] }]);
  await expect(requestUnlimitedSvg(bitmap)).rejects.toMatchObject({ code: "unlimitedSvgProviderMissing" });
  configure([{ ...provider, defaultBaseUrl: "" }]);
  await expect(requestUnlimitedSvg(bitmap)).rejects.toThrow(/URL/);
  expect(fetchMock).not.toHaveBeenCalled();
});

it.each([
  ["HTTP failure", () => new Response(null, { status: 503 }), /HTTP 503/],
  ["token limit even after a closing tag", () => sse([{ delta: { content: svg }, finish_reason: "length" }]), /incomplete/],
  ["unfinished SVG", () => sse([{ delta: { content: "<svg><path" } }]), /incomplete/],
  ["malformed XML", () => sse([{ delta: { content: "<svg><path></svg>" } }]), /malformed XML/],
  ["provider SSE error", () => new Response('data: {"error":{"message":"failed"}}\n'), /inference error/],
])("rejects %s", async (_label, response, error) => {
  fetchMock.mockResolvedValueOnce(response());
  await expect(requestUnlimitedSvg(bitmap)).rejects.toThrow(error);
});

it("supports an OpenAI-compatible JSON completion", async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: "stop", message: { content: svg } }] }));
  await expect(requestUnlimitedSvg(bitmap)).resolves.toMatchObject({ svg });
});

it("recognizes the saved fetched model catalogue after a standalone editor reload", async () => {
  configure([{ ...provider, models: [] }]);
  localStorage.setItem(PROVIDER_MODELS_KEY, JSON.stringify({ [provider.id]: { text: [{ id: "baidu/Unlimited-SVG" }] } }));
  vi.resetModules();
  const { requestUnlimitedSvg: afterReload } = await import("../../src/canvas/agent/unlimited-svg-client.js");
  await expect(afterReload(bitmap)).resolves.toMatchObject({ svg });
});

it("aborts before submission and cancels a pending SSE reader", async () => {
  await expect(requestUnlimitedSvg(bitmap, { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: "AbortError" });
  expect(fetchMock).not.toHaveBeenCalled();
  const controller = new AbortController(), cancel = vi.fn();
  const body = new ReadableStream({ cancel });
  fetchMock.mockResolvedValueOnce(new Response(body));
  const pending = requestUnlimitedSvg(bitmap, { signal: controller.signal });
  await vi.waitFor(() => expect(body.locked).toBe(true));
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(cancel).toHaveBeenCalled();
});

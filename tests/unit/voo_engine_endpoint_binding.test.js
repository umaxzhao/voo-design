import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VOO_LOCAL_ENGINE_SERVICE } from "../../src/shared/local_engine_contract.js";

const DEFAULT = "http://127.0.0.1:1234";
const BOUND = "http://127.0.0.1:54009";

let status;
let client;

function jsonResponse(body) {
  return {
    ok: true,
    status: 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

beforeEach(async () => {
  vi.resetModules();
  status = vi.fn();
  globalThis.window = { vooDesktop: { localEngine: { status } } };
  // Fresh module state for every test: the endpoint binding is module-level.
  client = await import("../../src/shared/voo_engine_client.js");
});

afterEach(() => {
  delete globalThis.window;
  vi.unstubAllGlobals();
});

describe("desktop engine endpoint/credential binding", () => {
  it("binds endpoint and credential together from the desktop bridge", async () => {
    status.mockResolvedValue({ serving: true, endpoint: BOUND, token: "tok-desktop" });

    const discovered = await client.discoverVooLocalEngine({});

    expect(discovered.connected).toBe(true);
    expect(client.getConnectedVooEngineEndpoint()).toBe(BOUND);
    expect(client.getVooEngineAuthToken(BOUND)).toBe("tok-desktop");
    // The same credential must never be readable for another port.
    expect(client.getVooEngineAuthToken(DEFAULT)).toBeNull();
    expect(client.getVooEngineAuthToken()).toBeNull();
  });

  it("ignores a bridge answer that is not loopback", () => {
    expect(client.bindDesktopVooEngine("http://10.0.0.5:1234", "tok-remote")).toBeNull();
    expect(client.getDesktopVooEngineBinding()).toBeNull();
    expect(client.getConnectedVooEngineEndpoint()).toBeNull();
  });

  it("keeps the bound endpoint when a probe answers on the default port", async () => {
    status.mockResolvedValue({ serving: true, endpoint: BOUND, token: "tok-desktop" });
    await client.discoverVooLocalEngine({});
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ ok: true, service: VOO_LOCAL_ENGINE_SERVICE }),
    );

    const health = await client.fetchVooEngineHealth(DEFAULT, { fetch: fetchImpl });

    expect(health.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(client.getConnectedVooEngineEndpoint()).toBe(BOUND);
    expect(client.getVooEngineAuthToken(DEFAULT)).toBeNull();
  });

  it("resolves chat config to the bound endpoint with its credential only", async () => {
    status.mockResolvedValue({ serving: true, endpoint: BOUND, token: "tok-desktop" });
    await client.discoverVooLocalEngine({});
    const fetchImpl = vi.fn(async (url) => {
      if (!String(url).startsWith(BOUND)) throw new Error(`unexpected destination ${url}`);
      return jsonResponse({
        ok: true,
        models: [{ id: "qwen4-35b-a3b-iq4xs", installed: true }],
      });
    });

    const config = await client.resolveLocalEngineChatConfig("qwen4-35b-a3b-iq4xs", {
      fetch: fetchImpl,
    });

    expect(config.baseUrl).toBe(`${BOUND}/v1`);
    expect(config.apiKey).toBe("tok-desktop");
    expect(fetchImpl.mock.calls.every(([url]) => String(url).startsWith(BOUND))).toBe(true);
  });

  it("does not reach the default port after an explicit desktop endpoint error", async () => {
    status.mockResolvedValue({
      serving: false,
      endpoint: BOUND,
      error: "localEngine.spawnFailed",
    });
    const fetchSpy = vi.fn(async () => jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchSpy);

    await expect(
      client.resolveLocalEngineChatConfig("qwen4-35b-a3b-iq4xs"),
    ).rejects.toMatchObject({ code: "agentNotConfigured" });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(client.getConnectedVooEngineEndpoint()).toBeNull();
  });

  it("keeps the supported default when nothing is configured (web)", async () => {
    delete globalThis.window;
    vi.resetModules();
    const webClient = await import("../../src/shared/voo_engine_client.js");

    await expect(webClient.resolveVooEngineEndpoint()).resolves.toBe(DEFAULT);
    expect(webClient.getConnectedVooEngineEndpoint()).toBeNull();
  });

  it("returns null instead of the default when the desktop engine is down", async () => {
    status.mockResolvedValue({ serving: false, endpoint: BOUND, error: "localEngine.stopped" });

    await expect(client.resolveVooEngineEndpoint()).resolves.toBeNull();
  });

  it("refuses to build a chat config for a non-loopback endpoint", async () => {
    client.setConnectedVooEngineEndpoint("http://example.com:1234");

    await expect(
      client.resolveLocalEngineChatConfig("qwen4-35b-a3b-iq4xs"),
    ).rejects.toMatchObject({ code: "localBackend.notLoopback" });
  });
});

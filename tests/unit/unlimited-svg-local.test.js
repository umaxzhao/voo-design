import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  DEFAULT_UNLIMITED_SVG_BASE_URL as baseUrl, getLocalUnlimitedSvg, probeLocalUnlimitedSvg,
  removeLocalUnlimitedSvg, saveLocalUnlimitedSvg,
} from "../../src/shared/unlimited-svg-local.js";

let fetchMock;
beforeEach(() => {
  const store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: key => store.delete(key),
  });
  fetchMock = vi.fn(() => Promise.resolve(Response.json({ data: [{ id: "baidu/Unlimited-SVG" }] })));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

it("probes a compatible served model without saving or submitting an image", async () => {
  await expect(probeLocalUnlimitedSvg({ baseUrl })).resolves.toEqual({ model: "baidu/Unlimited-SVG" });
  expect(fetchMock).toHaveBeenCalledWith(baseUrl + "/models", expect.objectContaining({
    credentials: "omit", redirect: "error", headers: {},
  }));
  expect(fetchMock.mock.calls[0][1]).not.toHaveProperty("body");
  expect(await getLocalUnlimitedSvg()).toBeNull();
});

it("keeps endpoint-bound credentials out of settings readback and drops them on any endpoint change", async () => {
  await saveLocalUnlimitedSvg({ baseUrl, apiKey: "saved-key", model: "baidu/Unlimited-SVG" });
  expect(await getLocalUnlimitedSvg()).toEqual({ baseUrl, model: "baidu/Unlimited-SVG", hasApiKey: true });
  await probeLocalUnlimitedSvg({ baseUrl: baseUrl + "/", apiKey: "" });
  expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer saved-key");
  const changed = "http://127.0.0.1:10000/second/v1";
  await probeLocalUnlimitedSvg({ baseUrl: changed });
  expect(fetchMock.mock.calls[1][1].headers).toEqual({});
  await saveLocalUnlimitedSvg({ baseUrl: changed });
  expect(await getLocalUnlimitedSvg()).toEqual({ baseUrl: changed, model: "Unlimited-SVG", hasApiKey: false });
  await saveLocalUnlimitedSvg({ baseUrl: changed, apiKey: "replacement" });
  await saveLocalUnlimitedSvg({ baseUrl: changed, apiKey: null });
  expect((await getLocalUnlimitedSvg()).hasApiKey).toBe(false);
  await removeLocalUnlimitedSvg();
  expect(await getLocalUnlimitedSvg()).toBeNull();
});

it.each(["https://remote.example", "ftp://localhost/test", "http://a:b@localhost:10000/v1", "http://localhost/?token=secret", ""])(
  "rejects invalid local addresses before any requests (%s)", async value => {
    await expect(probeLocalUnlimitedSvg({ baseUrl: value })).rejects.toMatchObject({ code: "invalidLocalEndpoint" });
    await expect(saveLocalUnlimitedSvg({ baseUrl: value })).rejects.toMatchObject({ code: "invalidLocalEndpoint" });
    expect(fetchMock).not.toHaveBeenCalled();
  },
);

it.each([
  [Response.json({ data: [{ id: "other/Unlimited-SVG" }] }), "localModelUnavailable"],
  [new Response(null, { status: 403 }), "localModelUnauthorized"],
  [new Response(null, { status: 503 }), "localModelConnectionFailed"],
])("reports the probe failure without changing the saved config", async (response, code) => {
  await saveLocalUnlimitedSvg({ baseUrl });
  fetchMock.mockResolvedValueOnce(response);
  await expect(probeLocalUnlimitedSvg({ baseUrl: "http://localhost:10001" })).rejects.toMatchObject({ code });
  expect((await getLocalUnlimitedSvg()).baseUrl).toBe(baseUrl);
});

import { describe, expect, it, vi } from "vitest";
import {
  detectCountryByIp,
  hfEndpointForCountry,
  inferHfEndpointFromLocale,
  readHfEndpointPreference,
  resolveHfEndpoint,
} from "../../src/shared/hf_endpoint_preference.js";
import {
  VOO_HF_HUB_ORIGIN,
  VOO_HF_MIRROR_ORIGIN,
  VOO_LOCAL_ENGINE_SETTING_KEY,
} from "../../src/shared/local_engine_contract.js";

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

function countryFetch(country) {
  return vi.fn(async () => ({
    ok: true,
    json: async () => ({ country }),
  }));
}

describe("hf endpoint preference", () => {
  it("reads a stored preference and treats unset as null", () => {
    expect(readHfEndpointPreference(memoryStorage())).toBe(null);
    expect(
      readHfEndpointPreference(
        memoryStorage({ [VOO_LOCAL_ENGINE_SETTING_KEY.HF_ENDPOINT]: VOO_HF_MIRROR_ORIGIN }),
      ),
    ).toBe(VOO_HF_MIRROR_ORIGIN);
  });

  it("maps country codes to a source", () => {
    expect(hfEndpointForCountry("CN")).toBe(VOO_HF_MIRROR_ORIGIN);
    expect(hfEndpointForCountry("cn")).toBe(VOO_HF_MIRROR_ORIGIN);
    expect(hfEndpointForCountry("US")).toBe(VOO_HF_HUB_ORIGIN);
    expect(hfEndpointForCountry("")).toBe(VOO_HF_HUB_ORIGIN);
  });

  it("falls back to language and time zone", () => {
    expect(inferHfEndpointFromLocale({ languages: ["zh-CN"], timeZone: "America/Los_Angeles" })).toBe(
      VOO_HF_MIRROR_ORIGIN,
    );
    expect(inferHfEndpointFromLocale({ languages: ["en-US"], timeZone: "Asia/Shanghai" })).toBe(
      VOO_HF_MIRROR_ORIGIN,
    );
    expect(inferHfEndpointFromLocale({ languages: ["en-US"], timeZone: "Europe/Berlin" })).toBe(
      VOO_HF_HUB_ORIGIN,
    );
  });

  it("detects the country by IP and tolerates lookup failures", async () => {
    expect(await detectCountryByIp({ fetch: countryFetch("cn") })).toBe("CN");
    expect(
      await detectCountryByIp({
        fetch: vi.fn(async () => {
          throw new Error("offline");
        }),
      }),
    ).toBe("");
  });

  it("prefers a stored choice without any network lookup", async () => {
    const fetchImpl = countryFetch("CN");
    const storage = memoryStorage({ [VOO_LOCAL_ENGINE_SETTING_KEY.HF_ENDPOINT]: VOO_HF_HUB_ORIGIN });
    expect(await resolveHfEndpoint({ storage, fetch: fetchImpl })).toBe(VOO_HF_HUB_ORIGIN);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("uses the IP country and caches the resolved source", async () => {
    const storage = memoryStorage();
    const resolved = await resolveHfEndpoint({ storage, fetch: countryFetch("CN") });
    expect(resolved).toBe(VOO_HF_MIRROR_ORIGIN);
    expect(storage.getItem(VOO_LOCAL_ENGINE_SETTING_KEY.HF_ENDPOINT)).toBe(VOO_HF_MIRROR_ORIGIN);
  });

  it("uses the locale fallback when the IP lookup fails", async () => {
    const offline = vi.fn(async () => {
      throw new Error("blocked");
    });
    expect(
      await resolveHfEndpoint({
        storage: memoryStorage(),
        fetch: offline,
        languages: ["zh-CN"],
        timeZone: "Asia/Shanghai",
      }),
    ).toBe(VOO_HF_MIRROR_ORIGIN);
    expect(
      await resolveHfEndpoint({
        storage: memoryStorage(),
        fetch: offline,
        languages: ["en-US"],
        timeZone: "America/New_York",
      }),
    ).toBe(VOO_HF_HUB_ORIGIN);
  });
});

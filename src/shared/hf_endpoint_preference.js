/**
 * Picks the default Hugging Face download source (Hub vs HF-Mirror).
 *
 * A stored user choice always wins. Otherwise we ask a tiny IP geolocation
 * service for the country code and prefer the mirror where the Hub is known
 * to be unreliable (mainland China). When the lookup is blocked, slow, or
 * offline we fall back to the system language / time zone, which stays
 * correct behind a VPN where the IP alone would be misleading.
 *
 * The resolved value is cached in localStorage so the lookup happens at most
 * once, and the user can always override it in the model settings.
 */

import {
  VOO_HF_HUB_ORIGIN,
  VOO_HF_MIRROR_ORIGIN,
  VOO_LOCAL_ENGINE_SETTING_KEY,
  normalizeHfEndpoint,
} from "./local_engine_contract.js";

/** Countries where huggingface.co is commonly blocked or unreliable. */
const MIRROR_COUNTRY_CODES = new Set(["CN"]);

const IP_LOOKUP_URL = "https://api.country.is/";
const DEFAULT_IP_LOOKUP_TIMEOUT_MS = 1800;

/**
 * Reads an explicitly stored preference. Returns null when unset (as opposed
 * to the contract helper, which folds "unset" into the Hub default).
 */
export function readHfEndpointPreference(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(VOO_LOCAL_ENGINE_SETTING_KEY.HF_ENDPOINT);
    if (!raw) return null;
    const normalized = normalizeHfEndpoint(raw);
    return normalized;
  } catch {
    return null;
  }
}

export function inferHfEndpointFromLocale({ languages, timeZone } = {}) {
  const tags = Array.isArray(languages) && languages.length > 0
    ? languages
    : [typeof navigator !== "undefined" ? navigator.language : ""];
  if (tags.some((tag) => /^zh\b/i.test(String(tag || "")))) {
    return VOO_HF_MIRROR_ORIGIN;
  }
  const zone =
    timeZone ??
    (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      } catch {
        return "";
      }
    })();
  if (/^Asia\/(Shanghai|Chongqing|Harbin|Urumqi)$/i.test(String(zone || ""))) {
    return VOO_HF_MIRROR_ORIGIN;
  }
  return VOO_HF_HUB_ORIGIN;
}

/**
 * Returns an upper-case ISO country code, or "" when the lookup fails.
 * Failures are expected (offline machines, filtered networks) and are never
 * surfaced to the user.
 */
export async function detectCountryByIp({
  fetch: fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_IP_LOOKUP_TIMEOUT_MS,
} = {}) {
  if (typeof fetchImpl !== "function") return "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(IP_LOOKUP_URL, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!response?.ok) return "";
    const data = await response.json();
    return String(data?.country || "").trim().toUpperCase();
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

export function hfEndpointForCountry(countryCode) {
  const code = String(countryCode || "").trim().toUpperCase();
  return code && MIRROR_COUNTRY_CODES.has(code)
    ? VOO_HF_MIRROR_ORIGIN
    : VOO_HF_HUB_ORIGIN;
}

/**
 * Resolves the source to use now: stored choice, else IP country, else locale
 * heuristic. With `persist` the result is cached for subsequent launches.
 */
export async function resolveHfEndpoint({
  storage = globalThis.localStorage,
  fetch: fetchImpl = globalThis.fetch,
  timeoutMs,
  languages,
  timeZone,
  persist = true,
} = {}) {
  const stored = readHfEndpointPreference(storage);
  if (stored) return stored;

  const country = await detectCountryByIp({ fetch: fetchImpl, timeoutMs });
  const endpoint = country
    ? hfEndpointForCountry(country)
    : inferHfEndpointFromLocale({ languages, timeZone });

  if (persist) {
    try {
      storage?.setItem?.(VOO_LOCAL_ENGINE_SETTING_KEY.HF_ENDPOINT, endpoint);
    } catch {
      // storage may be unavailable; the in-memory value still works
    }
  }
  return endpoint;
}

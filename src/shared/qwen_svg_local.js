/**
 * Qwen-SVG as an experimental local vector model.
 *
 * The upstream project (https://github.com/QwenLM/Qwen-SVG) publishes a README
 * and a technical report but, so far, no inference code or weights. This module
 * therefore registers the model as an experimental, opt-in entry that talks to
 * any OpenAI-compatible local server the user points it at; it never claims a
 * download that does not exist.
 *
 * Pure JS (no DOM/Node) so the renderer, Electron main process and unit tests
 * share one contract.
 */

import { resolveChatCompletionsUrl } from "./chat_completions_url.js";
import { isLoopbackUrl } from "./local_transport.js";
import { credentialArea } from "./providers/credential_store.js";
import { getSettingAsync, setSetting } from "./settings.js";

export const QWEN_SVG_MODEL_IDS = Object.freeze([
  "Qwen-SVG",
  "Qwen/Qwen-SVG",
  "qwen-svg",
]);

/** Opt-in switch: Qwen-SVG is experimental and off until the user enables it. */
export const QWEN_SVG_ENABLED_KEY = "voo.vector.qwenSvg.enabled";
/** Endpoint + credential live together in the local credential area. */
export const QWEN_SVG_CONFIG_KEY = "voo.local.qwen-svg";
export const DEFAULT_QWEN_SVG_BASE_URL = "http://127.0.0.1:10001/v1";

/**
 * Registry entry consumed by vector-generation code (and, later, settings UI).
 * `weights.status` is deliberately honest: no HF repo id has been published,
 * so there is nothing to download or pin yet.
 */
export const QWEN_SVG_MODEL_ENTRY = Object.freeze({
  id: "qwen-svg",
  name: "Qwen-SVG (Experimental)",
  capability: "vectorize",
  capabilities: Object.freeze(["vectorize", "code-generation"]),
  tier: "experimental",
  runtime: "openai-compatible",
  provider: "local",
  modelIds: QWEN_SVG_MODEL_IDS,
  upstream: "https://github.com/QwenLM/Qwen-SVG",
  technicalReport: "https://github.com/QwenLM/Qwen-SVG/blob/main/Qwen-SVG-tech-report.pdf",
  weights: Object.freeze({
    status: "unreleased",
    hfRepo: null,
    repoUrl: null,
    license: null,
  }),
  enabledByDefault: false,
  defaultBaseUrl: DEFAULT_QWEN_SVG_BASE_URL,
});

/** Registry of experimental vector models exposed by this module. */
export const QWEN_SVG_MODEL_REGISTRY = Object.freeze([QWEN_SVG_MODEL_ENTRY]);

export function isQwenSvgModel(id) {
  return QWEN_SVG_MODEL_IDS.includes(id);
}

export function getQwenSvgModelEntry(id = "qwen-svg") {
  return QWEN_SVG_MODEL_REGISTRY.find(entry => entry.id === id) ?? null;
}

export async function isQwenSvgEnabled() {
  return (await getSettingAsync(QWEN_SVG_ENABLED_KEY)) === true;
}

export async function setQwenSvgEnabled(enabled) {
  await setSetting(QWEN_SVG_ENABLED_KEY, Boolean(enabled));
  return Boolean(enabled);
}

function failure(code) {
  return Object.assign(new Error(code), { code });
}

function canonicalBase(input) {
  if (!isLoopbackUrl(input)) throw failure("invalidLocalEndpoint");
  const url = new URL(input);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw failure("invalidLocalEndpoint");
  }
  return resolveChatCompletionsUrl(url.href).slice(0, -"/chat/completions".length);
}

async function readConfig() {
  const stored = await credentialArea("local").get(QWEN_SVG_CONFIG_KEY);
  return stored[QWEN_SVG_CONFIG_KEY] ?? null;
}

function publicConfig(config) {
  return config && { baseUrl: config.baseUrl, model: config.model, hasApiKey: Boolean(config.apiKey) };
}

export async function getLocalQwenSvg() {
  return publicConfig(await readConfig());
}

// Blank input keeps a key only for the same endpoint, null explicitly clears it.
async function configFor({ baseUrl, apiKey, model }) {
  const base = canonicalBase(baseUrl);
  const saved = await readConfig();
  const sameEndpoint = saved?.baseUrl === base;
  const id = model ?? (sameEndpoint ? saved.model : QWEN_SVG_MODEL_IDS[0]);
  if (!isQwenSvgModel(id)) throw failure("localModelUnavailable");
  const key = apiKey === null ? "" : apiKey?.trim() || (sameEndpoint ? saved.apiKey : "");
  return { baseUrl: base, model: id, apiKey: key };
}

/** Store the endpoint and its credential together, including on desktop safeStorage. */
export async function saveLocalQwenSvg(input) {
  const config = await configFor(input);
  await credentialArea("local").set({ [QWEN_SVG_CONFIG_KEY]: config });
  return publicConfig(config);
}

export async function removeLocalQwenSvg() {
  await credentialArea("local").remove(QWEN_SVG_CONFIG_KEY);
}

/** The inference client consumes the same endpoint that was configured or tested. */
export async function localQwenSvgEndpoint() {
  const config = await readConfig();
  if (!config) return null;
  const url = canonicalBase(config.baseUrl) + "/chat/completions";
  if (!isQwenSvgModel(config.model)) throw failure("localModelUnavailable");
  return { url, model: config.model, apiKey: config.apiKey };
}

/** Probe the draft without persisting it or sending a generation prompt. */
export async function probeLocalQwenSvg({ baseUrl, apiKey, signal }) {
  const config = await configFor({ baseUrl, apiKey });
  const timeout = AbortSignal.timeout(8000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const response = await fetch(config.baseUrl + "/models", {
      signal: requestSignal,
      credentials: "omit",
      redirect: "error",
      headers: config.apiKey ? { Authorization: "Bearer " + config.apiKey } : {},
    });
    if (response.status === 401 || response.status === 403) throw failure("localModelUnauthorized");
    if (!response.ok) throw failure("localModelConnectionFailed");
    const { data } = await response.json();
    const model = QWEN_SVG_MODEL_IDS.find(id => Array.isArray(data) && data.some(entry => entry?.id === id));
    if (!model) throw failure("localModelUnavailable");
    return { model };
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (typeof error?.code === "string") throw error;
    throw failure("localModelConnectionFailed");
  }
}

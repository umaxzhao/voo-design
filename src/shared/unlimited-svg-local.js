import { resolveChatCompletionsUrl } from "./chat_completions_url.js";
import { isLoopbackUrl } from "./local_transport.js";
import { credentialArea } from "./providers/credential_store.js";

export const DEFAULT_UNLIMITED_SVG_BASE_URL = "http://127.0.0.1:10000/v1";
const CONFIG_KEY = "voo.local.unlimited-svg";
const MODEL_IDS = ["Unlimited-SVG", "baidu/Unlimited-SVG"];

export function isUnlimitedSvgModel(id) {
  return MODEL_IDS.includes(id);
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
  const stored = await credentialArea("local").get(CONFIG_KEY);
  return stored[CONFIG_KEY] ?? null;
}

function publicConfig(config) {
  return config && { baseUrl: config.baseUrl, model: config.model, hasApiKey: Boolean(config.apiKey) };
}

export async function getLocalUnlimitedSvg() {
  return publicConfig(await readConfig());
}

// Blank input keeps a key only for the same endpoint, null explicitly clears it.
async function configFor({ baseUrl, apiKey, model }) {
  const base = canonicalBase(baseUrl);
  const saved = await readConfig();
  const sameEndpoint = saved?.baseUrl === base;
  const id = model ?? (sameEndpoint ? saved.model : MODEL_IDS[0]);
  if (!isUnlimitedSvgModel(id)) throw failure("localModelUnavailable");
  const key = apiKey === null ? "" : apiKey?.trim() || (sameEndpoint ? saved.apiKey : "");
  return { baseUrl: base, model: id, apiKey: key };
}

/** Store the endpoint and its credential together, including on desktop safeStorage. */
export async function saveLocalUnlimitedSvg(input) {
  const config = await configFor(input);
  await credentialArea("local").set({ [CONFIG_KEY]: config });
  return publicConfig(config);
}

export async function removeLocalUnlimitedSvg() {
  await credentialArea("local").remove(CONFIG_KEY);
}

/** The inference client consumes the same endpoint that was configured or tested. */
export async function localUnlimitedSvgEndpoint() {
  const config = await readConfig();
  if (!config) return null;
  const url = canonicalBase(config.baseUrl) + "/chat/completions";
  if (!isUnlimitedSvgModel(config.model)) throw failure("localModelUnavailable");
  return { url, model: config.model, apiKey: config.apiKey };
}

/** Probe the draft without persisting it or sending image data. */
export async function probeLocalUnlimitedSvg({ baseUrl, apiKey, signal }) {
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
    const model = MODEL_IDS.find(id => Array.isArray(data) && data.some(entry => entry?.id === id));
    if (!model) throw failure("localModelUnavailable");
    return { model };
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (typeof error?.code === "string") throw error;
    throw failure("localModelConnectionFailed");
  }
}

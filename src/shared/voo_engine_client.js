/**
 * Unified VOO Local Engine client (Plan A).
 *
 * Talks to the single loopback VOO Local Engine daemon (`127.0.0.1:1234` by
 * default) shared by Web (`voo.run` / localhost) and the lightweight Electron
 * desktop app, while preserving full compatibility with standalone `sd-server`
 * (`/sdcpp/v1/*`) endpoints.
 */

import {
  LocalBackendError,
  isLoopbackUrl,
  localRequest,
  normaliseEndpoint,
} from "./local_transport.js";
import { LOCAL_CAPABILITY } from "./local_capabilities.js";
import {
  VOO_LOCAL_CAPABILITY_ID,
  VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT,
  VOO_LOCAL_ENGINE_SERVICE,
  isValidAssetFilename,
} from "./local_engine_contract.js";
import {
  getActiveRemoteEngineEndpoint,
  getActiveRemoteServer,
  getActiveRemoteServerToken,
  isPairedRemoteServerUrl,
} from "./remote_server_client.js";

export const VOO_ENGINE_DEFAULT_ENDPOINT = VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT;
export const VOO_ENGINE_LABEL = "VOO Local Engine";

const TOKEN_BY_ENDPOINT = new Map();
let connectedEngineEndpoint = null;
// The desktop bridge is the trusted source for the engine endpoint *and* its
// credential. Capturing them together keeps a token from ever traveling to a
// different host or port than the one it was issued for.
let desktopEngineBinding = null;

function resolveEffectiveEndpoint(endpoint) {
  if (endpoint && endpoint !== VOO_ENGINE_DEFAULT_ENDPOINT) {
    return normaliseEndpoint(endpoint);
  }
  const remoteEndpoint = getActiveRemoteEngineEndpoint();
  if (remoteEndpoint) return normaliseEndpoint(remoteEndpoint);
  return normaliseEndpoint(endpoint || VOO_ENGINE_DEFAULT_ENDPOINT);
}

function endpointUrl(endpoint, pathname) {
  return `${resolveEffectiveEndpoint(endpoint)}${pathname}`;
}

export function getConnectedVooEngineEndpoint() {
  return (
    getActiveRemoteEngineEndpoint() ||
    desktopEngineBinding?.endpoint ||
    connectedEngineEndpoint
  );
}

export function setConnectedVooEngineEndpoint(endpoint) {
  const next = endpoint ? normaliseEndpoint(endpoint) : null;
  // While the desktop bridge is serving, it owns the endpoint: a probe that
  // happens to answer on the default 1234 must not silently take over, or the
  // bound credential could be sent to another port.
  if (desktopEngineBinding && next !== desktopEngineBinding.endpoint) {
    return desktopEngineBinding.endpoint;
  }
  connectedEngineEndpoint = next;
  return connectedEngineEndpoint;
}

/** The endpoint+credential pair reported by the trusted desktop bridge. */
export function getDesktopVooEngineBinding() {
  return desktopEngineBinding ? { ...desktopEngineBinding } : null;
}

/**
 * Binds the desktop endpoint and its credential atomically. Only loopback
 * engines are accepted: a bridge answer pointing elsewhere is ignored rather
 * than trusted with a token.
 */
export function bindDesktopVooEngine(endpoint, token) {
  const base = normaliseEndpoint(endpoint);
  if (!base || !isLoopbackUrl(base)) return null;
  if (desktopEngineBinding && desktopEngineBinding.endpoint !== base) {
    // The bridge moved: its old credential must not survive at the old port.
    TOKEN_BY_ENDPOINT.delete(desktopEngineBinding.endpoint);
  }
  desktopEngineBinding = {
    endpoint: base,
    token: token ? String(token) : null,
  };
  connectedEngineEndpoint = base;
  if (desktopEngineBinding.token) setVooEngineAuthToken(base, desktopEngineBinding.token);
  return { ...desktopEngineBinding };
}

/**
 * Endpoint the renderer should talk to: the connected/bound one, else the
 * desktop bridge's answer, else the supported default when nothing is
 * configured (web or extension). A desktop app whose engine is down gets
 * `null` and must not fall back to the default port.
 */
export async function resolveVooEngineEndpoint({ timeoutMs = 1500, fetch: fetchImpl } = {}) {
  const connected = getConnectedVooEngineEndpoint();
  if (connected) return connected;
  const desktopBridge =
    typeof window !== "undefined" ? window.vooDesktop?.localEngine : null;
  if (desktopBridge && !fetchImpl) {
    const discovered = await discoverVooLocalEngine({ timeoutMs }).catch(() => null);
    return discovered?.connected && discovered.endpoint ? discovered.endpoint : null;
  }
  return VOO_ENGINE_DEFAULT_ENDPOINT;
}

export function getVooEngineAuthToken(endpoint = VOO_ENGINE_DEFAULT_ENDPOINT) {
  const base = resolveEffectiveEndpoint(endpoint);
  if (isPairedRemoteServerUrl(base)) {
    return getActiveRemoteServerToken(base);
  }
  return TOKEN_BY_ENDPOINT.get(base) ?? null;
}

export function setVooEngineAuthToken(endpoint, token) {
  const key = normaliseEndpoint(endpoint || VOO_ENGINE_DEFAULT_ENDPOINT);
  if (token) TOKEN_BY_ENDPOINT.set(key, String(token));
  else TOKEN_BY_ENDPOINT.delete(key);
}

export function clearVooEngineAuthToken(endpoint = VOO_ENGINE_DEFAULT_ENDPOINT) {
  TOKEN_BY_ENDPOINT.delete(normaliseEndpoint(endpoint || VOO_ENGINE_DEFAULT_ENDPOINT));
}

export function vooEngineAssetUrl(filename, endpoint = getConnectedVooEngineEndpoint()) {
  if (!endpoint || !isValidAssetFilename(filename)) return null;
  const url = endpointUrl(endpoint, `/assets/${encodeURIComponent(filename)}`);
  if (isPairedRemoteServerUrl(url)) {
    const token = getActiveRemoteServerToken(url);
    if (token) return `${url}?token=${encodeURIComponent(token)}`;
  }
  return url;
}

async function authHeaders(endpoint, { token, fetch: fetchImpl, pairCode } = {}) {
  const base = resolveEffectiveEndpoint(endpoint);
  if (isPairedRemoteServerUrl(base)) {
    const remoteToken = token || getActiveRemoteServerToken(base);
    return remoteToken ? { Authorization: `Bearer ${remoteToken}` } : {};
  }
  let activeToken = token || getVooEngineAuthToken(base);
  if (!activeToken && typeof window !== "undefined" && window.vooDesktop?.localEngine?.status) {
    try {
      const desktopStatus = await window.vooDesktop.localEngine.status();
      const desktopEndpoint = desktopStatus?.endpoint
        ? normaliseEndpoint(desktopStatus.endpoint)
        : null;
      if (desktopStatus?.serving && desktopEndpoint) {
        bindDesktopVooEngine(desktopEndpoint, desktopStatus.token);
        // The bridge token belongs to the bridge endpoint only.
        if (desktopEndpoint === base && desktopStatus.token) {
          activeToken = desktopStatus.token;
        }
      }
    } catch {
      // fall through to HTTP handshake
    }
  }
  if (!activeToken) {
    try {
      const hand = await handshakeVooLocalEngine(base, {
        pairCode,
        fetch: fetchImpl,
      });
      if (hand?.token) activeToken = hand.token;
    } catch {
      // let request surface 401 cleanly
    }
  }
  return activeToken ? { Authorization: `Bearer ${activeToken}` } : {};
}

// ---- Unified VOO Local Engine API ----

export async function fetchVooEngineHealth(
  endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
  { timeoutMs = 2500, fetch: fetchImpl } = {},
) {
  const health = await localRequest(endpointUrl(endpoint, "/health"), {
    timeoutMs,
    fetch: fetchImpl,
  });
  if (health?.ok && health?.service === VOO_LOCAL_ENGINE_SERVICE) {
    setConnectedVooEngineEndpoint(endpoint || VOO_ENGINE_DEFAULT_ENDPOINT);
  }
  return health;
}

export async function handshakeVooLocalEngine(
  endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
  { client = "web", pairCode = "", timeoutMs = 4000, fetch: fetchImpl } = {},
) {
  const base = normaliseEndpoint(endpoint || VOO_ENGINE_DEFAULT_ENDPOINT);
  const res = await localRequest(endpointUrl(base, "/auth/handshake"), {
    method: "POST",
    json: { client, ...(pairCode ? { pairCode } : {}) },
    headers: {
      "X-Voo-Client": client,
      ...(pairCode ? { "X-Voo-Pair-Code": pairCode } : {}),
    },
    timeoutMs,
    fetch: fetchImpl,
  });
  if (res?.ok && res?.token) {
    setVooEngineAuthToken(base, res.token);
    setConnectedVooEngineEndpoint(base);
  }
  return res;
}

export async function discoverVooLocalEngine({
  endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
  ensureDesktopRunning = false,
  pairCode = "",
  timeoutMs = 2500,
  fetch: fetchImpl,
} = {}) {
  // When paired to an active Remote VOO Server, all model discovery & inference
  // route to that remote server instead of the local machine.
  const activeRemote = getActiveRemoteServer();
  const remoteEndpoint = activeRemote ? getActiveRemoteEngineEndpoint() : null;
  const usingRemote = Boolean(
    remoteEndpoint &&
      (endpoint === VOO_ENGINE_DEFAULT_ENDPOINT ||
        normaliseEndpoint(endpoint) === normaliseEndpoint(remoteEndpoint)),
  );

  if (usingRemote && remoteEndpoint) {
    try {
      const base = normaliseEndpoint(remoteEndpoint);
      const health = await fetchVooEngineHealth(base, {
        timeoutMs: Math.max(timeoutMs, 5000),
        fetch: fetchImpl,
      });
      if (!health?.ok || health?.service !== VOO_LOCAL_ENGINE_SERVICE) {
        return {
          connected: false,
          source: "remote",
          remoteServer: activeRemote,
          endpoint: base,
          health: null,
          capabilities: null,
          runtimes: null,
          modelsRoot: null,
          models: [],
        };
      }
      const [capRes, modRes] = await Promise.all([
        fetchVooEngineCapabilities(base, { timeoutMs: 5000, fetch: fetchImpl }).catch(() => null),
        fetchVooEngineModels(base, { timeoutMs: 5000, fetch: fetchImpl }).catch(() => null),
      ]);
      return {
        connected: true,
        source: "remote",
        remoteServer: activeRemote,
        endpoint: base,
        health,
        hardware: capRes?.hardware ?? health?.hardware ?? null,
        capabilities: capRes?.capabilities ?? null,
        runtimes: capRes?.runtimes ?? health?.runtimes ?? null,
        modelsRoot: modRes?.modelsRoot ?? health?.modelsRoot ?? null,
        storage: modRes?.storage ?? null,
        models: modRes?.models ?? [],
      };
    } catch {
      return {
        connected: false,
        source: "remote",
        remoteServer: activeRemote,
        endpoint: normaliseEndpoint(remoteEndpoint),
        health: null,
        capabilities: null,
        runtimes: null,
        modelsRoot: null,
        models: [],
      };
    }
  }

  const desktopBridge =
    typeof window !== "undefined" ? window.vooDesktop?.localEngine : null;

  if (desktopBridge && !fetchImpl) {
    const status = ensureDesktopRunning
      ? await desktopBridge.ensureRunning()
      : await desktopBridge.status();
    if (status?.serving) {
      const ep = status.endpoint || endpoint;
      bindDesktopVooEngine(ep, status.token);
      return {
        connected: true,
        source: status.mode || "desktop",
        endpoint: ep,
        health: status.health,
        hardware: status.hardware ?? status.health?.hardware ?? null,
        capabilities: status.capabilities,
        runtimes: status.runtimes,
        modelsRoot: status.modelsRoot,
        storage: status.storage ?? null,
        models: status.models || [],
      };
    }
    return {
      connected: false,
      source: "desktop",
      endpoint: status?.endpoint || endpoint,
      error: status?.error || status?.code || null,
      health: null,
      capabilities: null,
      runtimes: null,
      modelsRoot: status?.modelsRoot ?? null,
      models: [],
    };
  }

  try {
    const base = normaliseEndpoint(endpoint || VOO_ENGINE_DEFAULT_ENDPOINT);
    const health = await fetchVooEngineHealth(base, { timeoutMs, fetch: fetchImpl });
    if (!health?.ok || health?.service !== VOO_LOCAL_ENGINE_SERVICE) {
      setConnectedVooEngineEndpoint(null);
      return { connected: false, source: "web", endpoint: base, health: null, models: [] };
    }
    if (!getVooEngineAuthToken(base)) {
      await handshakeVooLocalEngine(base, {
        client: "web",
        pairCode,
        timeoutMs,
        fetch: fetchImpl,
      }).catch(() => {});
    }
    const [capRes, modRes] = await Promise.all([
      fetchVooEngineCapabilities(base, { timeoutMs, fetch: fetchImpl }).catch(() => null),
      fetchVooEngineModels(base, { timeoutMs, fetch: fetchImpl }).catch(() => null),
    ]);
    return {
      connected: true,
      source: "web",
      endpoint: base,
      health,
      hardware: capRes?.hardware ?? health?.hardware ?? null,
      capabilities: capRes?.capabilities ?? null,
      runtimes: capRes?.runtimes ?? health?.runtimes ?? null,
      modelsRoot: modRes?.modelsRoot ?? health?.modelsRoot ?? null,
      storage: modRes?.storage ?? null,
      models: modRes?.models ?? [],
    };
  } catch {
    setConnectedVooEngineEndpoint(null);
    return {
      connected: false,
      source: "web",
      endpoint: normaliseEndpoint(endpoint || VOO_ENGINE_DEFAULT_ENDPOINT),
      health: null,
      capabilities: null,
      runtimes: null,
      modelsRoot: null,
      models: [],
    };
  }
}

export async function fetchVooEngineCapabilities(
  endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
  { timeoutMs = 3000, fetch: fetchImpl } = {},
) {
  return localRequest(endpointUrl(endpoint, "/capabilities"), {
    timeoutMs,
    fetch: fetchImpl,
  });
}

export async function fetchVooEngineModels(
  endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
  { timeoutMs = 3000, fetch: fetchImpl } = {},
) {
  return localRequest(endpointUrl(endpoint, "/models"), {
    timeoutMs,
    fetch: fetchImpl,
  });
}

/**
 * The LLM the engine would run for a request: memory-aware, resolved before
 * the first turn so the UI can name it and gate capabilities correctly.
 */
export async function fetchVooEnginePlannedLlm(
  endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
  requestedModelId = "",
  { timeoutMs = 3000, fetch: fetchImpl } = {},
) {
  const query = requestedModelId
    ? `?requested=${encodeURIComponent(String(requestedModelId).replace(/^local::/i, ""))}`
    : "";
  return localRequest(endpointUrl(endpoint, `/models/planned${query}`), {
    timeoutMs,
    fetch: fetchImpl,
  });
}

/** Installed local LLM candidates with their size and whether they fit this machine. */
export async function fetchVooEngineLlmCandidates(
  endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
  { timeoutMs = 3000, fetch: fetchImpl } = {},
) {
  return localRequest(endpointUrl(endpoint, "/models/llm-candidates"), {
    timeoutMs,
    fetch: fetchImpl,
  });
}

/**
 * Resolves the unified Local Engine Unlimited-SVG endpoint when the engine is
 * connected and the `unlimited-svg` model + runtime are ready.
 */
export async function resolveLocalEngineUnlimitedSvgEndpoint({ fetch: fetchImpl } = {}) {
  const endpoint = getConnectedVooEngineEndpoint();
  if (!endpoint) return null;
  try {
    const modelsRes = await fetchVooEngineModels(endpoint, { timeoutMs: 2000, fetch: fetchImpl });
    const entry = modelsRes?.models?.find((m) => m.id === "unlimited-svg");
    if (!entry?.installed || !entry?.runtimeReady) return null;
    const headers = await authHeaders(endpoint, { fetch: fetchImpl });
    const auth = headers.Authorization || "";
    const apiKey = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length) : "";
    return {
      url: endpointUrl(endpoint, "/v1/unlimited-svg/chat/completions"),
      apiKey,
      model: "Unlimited-SVG",
    };
  } catch {
    return null;
  }
}

/**
 * Resolves an OpenAI-compatible chat config pointing at VOO Local Engine's
 * `/v1/chat/completions` endpoint (auto-spawning `llama-server` with the
 * installed local multimodal LLM such as Qwen 4 35B A3B).
 */
export async function resolveLocalEngineChatConfig(
  modelId = "qwen4-35b-a3b-iq4xs",
  { fetch: fetchImpl } = {},
) {
  let endpoint = getConnectedVooEngineEndpoint();
  if (!endpoint) {
    const discovered = await discoverVooLocalEngine({
      timeoutMs: 2500,
      fetch: fetchImpl,
    }).catch(() => null);
    if (discovered?.connected && discovered?.endpoint) {
      endpoint = discovered.endpoint;
    }
  }
  if (!endpoint) {
    throw Object.assign(new Error("agentNotConfigured"), {
      code: "agentNotConfigured",
    });
  }
  // Never hand out a chat config for a non-loopback (or unpaired) destination:
  // the credential and the conversation must stay on this machine.
  const chatBase = resolveEffectiveEndpoint(endpoint);
  if (!isLoopbackUrl(chatBase) && !isPairedRemoteServerUrl(chatBase)) {
    throw Object.assign(new LocalBackendError("localBackend.notLoopback", { url: chatBase }), {
      code: "localBackend.notLoopback",
    });
  }
  // Do not claim a chat config for a catalog model the engine reports as
  // uninstalled: the request would fail later with an opaque server error.
  const modelsRes = await fetchVooEngineModels(endpoint, {
    timeoutMs: 2000,
    fetch: fetchImpl,
  }).catch(() => null);
  const selected = Array.isArray(modelsRes?.models)
    ? modelsRes.models.find((model) => model.id === modelId)
    : null;
  if (selected && !selected.installed) {
    throw Object.assign(new Error(`Local model ${modelId} is not installed.`), {
      code: "localModelUnavailable",
      modelId,
    });
  }
  const headers = await authHeaders(endpoint, { fetch: fetchImpl });
  const auth = headers.Authorization || "";
  const apiKey = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length) : "";
  return {
    baseUrl: endpointUrl(endpoint, "/v1"),
    apiKey: apiKey || "voo-local",
    model: modelId || "qwen4-35b-a3b-iq4xs",
    protocol: "openai",
  };
}

/**
 * Resolve the active local image generation provider & model (preferring
 * Qwen Image 2.1 when installed, then FLUX.2 Klein 4B) so VOO Bot canvas
 * tools (`generate_image`, `edit_image`) work out-of-the-box with zero cloud
 * API keys whenever VOO Local Engine is running.
 */
export async function resolveLocalEngineImageConfig({ fetch: fetchImpl } = {}) {
  let endpoint = getConnectedVooEngineEndpoint();
  let capabilities = null;
  if (!endpoint) {
    const discovered = await discoverVooLocalEngine({
      timeoutMs: 2000,
      fetch: fetchImpl,
    }).catch(() => null);
    if (discovered?.connected && discovered?.endpoint) {
      endpoint = discovered.endpoint;
      capabilities = discovered.capabilities || null;
    }
  }
  if (!endpoint) return null;
  if (!capabilities) {
    capabilities = await localRequest(endpointUrl(endpoint, "/capabilities"), {
      timeoutMs: 2000,
      fetch: fetchImpl,
    }).catch(() => null);
  }
  const readyIds = Array.isArray(capabilities?.capabilities?.image?.readyModels)
    ? capabilities.capabilities.image.readyModels.filter((id) => typeof id === "string" && id.trim())
    : [];
  let candidateIds = [...readyIds];
  if (candidateIds.length === 0) {
    const models = Array.isArray(capabilities?.models) ? capabilities.models : [];
    candidateIds = models
      .filter((m) => m?.installed && (m.capability === "image" || m.runtime === "sd-server"))
      .map((m) => m.id)
      .filter(Boolean);
  }
  if (candidateIds.length === 0) {
    const modelsResp = await localRequest(endpointUrl(endpoint, "/models"), {
      timeoutMs: 2000,
      fetch: fetchImpl,
    }).catch(() => null);
    const list = Array.isArray(modelsResp?.models) ? modelsResp.models : [];
    candidateIds = list
      .filter((m) => m?.installed && (m.capability === "image" || m.runtime === "sd-server"))
      .map((m) => m.id)
      .filter(Boolean);
  }
  if (candidateIds.length === 0) return null;
  const preferredId =
    candidateIds.find((id) => id === "flux2-klein-4b" || id === "flux2-klein-4b-q4") ||
    candidateIds.find((id) => id === "qwen-image-2.1-q4" || id === "qwen-image-2.1") ||
    candidateIds[0];
  return {
    providerId: "local",
    modelId: preferredId,
  };
}

export async function setVooEngineStorageDir(
  modelsRoot,
  { endpoint = VOO_ENGINE_DEFAULT_ENDPOINT, token, fetch: fetchImpl } = {},
) {
  const desktopBridge =
    typeof window !== "undefined" ? window.vooDesktop?.localEngine : null;
  if (desktopBridge?.setStorageDir && !fetchImpl) {
    return desktopBridge.setStorageDir(modelsRoot);
  }
  const headers = await authHeaders(endpoint, { token, fetch: fetchImpl });
  return localRequest(endpointUrl(endpoint, "/models/storage"), {
    method: "POST",
    json: { modelsRoot },
    headers,
    timeoutMs: 10000,
    fetch: fetchImpl,
  });
}

export async function installVooEngineModel(
  modelId,
  {
    endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
    token,
    sourceUrl,
    expectedSha256,
    hfEndpoint,
    fetch: fetchImpl,
  } = {},
) {
  const headers = await authHeaders(endpoint, { token, fetch: fetchImpl });
  return localRequest(
    endpointUrl(endpoint, `/models/${encodeURIComponent(modelId)}/install`),
    {
      method: "POST",
      json: {
        ...(sourceUrl ? { sourceUrl } : {}),
        ...(expectedSha256 ? { expectedSha256 } : {}),
        ...(hfEndpoint ? { hfEndpoint } : {}),
      },
      headers,
      timeoutMs: 15000,
      fetch: fetchImpl,
    },
  );
}

export async function fetchVooEngineRuntimes(
  endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
  { timeoutMs = 3000, fetch: fetchImpl } = {},
) {
  return localRequest(endpointUrl(endpoint, "/runtimes"), {
    timeoutMs,
    fetch: fetchImpl,
  });
}

export async function installVooEngineRuntime(
  runtimeId,
  {
    endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
    token,
    runtimeBaseUrl,
    force = false,
    fetch: fetchImpl,
  } = {},
) {
  const headers = await authHeaders(endpoint, { token, fetch: fetchImpl });
  return localRequest(
    endpointUrl(endpoint, `/runtimes/${encodeURIComponent(runtimeId)}/install`),
    {
      method: "POST",
      json: {
        ...(runtimeBaseUrl ? { runtimeBaseUrl } : {}),
        ...(force ? { force: true } : {}),
      },
      headers,
      timeoutMs: 15000,
      fetch: fetchImpl,
    },
  );
}

export async function getVooEngineModelProgress(
  modelId,
  { endpoint = VOO_ENGINE_DEFAULT_ENDPOINT, fetch: fetchImpl } = {},
) {
  return localRequest(
    endpointUrl(endpoint, `/models/${encodeURIComponent(modelId)}/progress`),
    { timeoutMs: 5000, fetch: fetchImpl },
  );
}

export async function cancelVooEngineModelInstall(
  modelId,
  { endpoint = VOO_ENGINE_DEFAULT_ENDPOINT, token, fetch: fetchImpl } = {},
) {
  const headers = await authHeaders(endpoint, { token, fetch: fetchImpl });
  return localRequest(
    endpointUrl(endpoint, `/models/${encodeURIComponent(modelId)}/cancel`),
    { method: "POST", headers, timeoutMs: 5000, fetch: fetchImpl },
  );
}

/** Pauses a running download; the partial file is kept for a later resume. */
export async function pauseVooEngineModelInstall(
  modelId,
  { endpoint = VOO_ENGINE_DEFAULT_ENDPOINT, token, fetch: fetchImpl } = {},
) {
  const headers = await authHeaders(endpoint, { token, fetch: fetchImpl });
  return localRequest(
    endpointUrl(endpoint, `/models/${encodeURIComponent(modelId)}/pause`),
    { method: "POST", headers, timeoutMs: 5000, fetch: fetchImpl },
  );
}

export async function removeVooEngineModel(
  modelId,
  { endpoint = VOO_ENGINE_DEFAULT_ENDPOINT, token, fetch: fetchImpl } = {},
) {
  const headers = await authHeaders(endpoint, { token, fetch: fetchImpl });
  return localRequest(
    endpointUrl(endpoint, `/models/${encodeURIComponent(modelId)}`),
    { method: "DELETE", headers, timeoutMs: 10000, fetch: fetchImpl },
  );
}

export async function submitVooUnifiedJob(
  { capability, model = null, input = {} },
  { endpoint = VOO_ENGINE_DEFAULT_ENDPOINT, token, fetch: fetchImpl } = {},
) {
  const headers = await authHeaders(endpoint, { token, fetch: fetchImpl });
  const res = await localRequest(endpointUrl(endpoint, "/jobs"), {
    method: "POST",
    json: { capability, model, input },
    headers,
    timeoutMs: 60000,
    fetch: fetchImpl,
  });
  const id = res?.job?.id;
  if (typeof id !== "string" || !id.trim()) {
    throw new LocalBackendError("localBackend.submitRejected", { res });
  }
  return { uid: id, job: res.job };
}

export async function pollVooUnifiedJob({
  endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
  uid,
  token,
  fetch: fetchImpl,
} = {}) {
  if (typeof uid !== "string" || !uid.trim()) {
    throw new LocalBackendError("localBackend.unknownTask");
  }
  const headers = await authHeaders(endpoint, { token, fetch: fetchImpl });
  const res = await localRequest(
    endpointUrl(endpoint, `/jobs/${encodeURIComponent(uid)}`),
    { headers, timeoutMs: 30000, fetch: fetchImpl },
  );
  return res?.job ?? null;
}

export async function cancelVooUnifiedJob({
  endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
  uid,
  token,
  fetch: fetchImpl,
} = {}) {
  if (typeof uid !== "string" || !uid.trim()) return { ok: false };
  try {
    const headers = await authHeaders(endpoint, { token, fetch: fetchImpl });
    await localRequest(
      endpointUrl(endpoint, `/jobs/${encodeURIComponent(uid)}`),
      { method: "DELETE", headers, timeoutMs: 15000, fetch: fetchImpl },
    );
    return { ok: true };
  } catch (error) {
    return { ok: false, code: error?.code ?? "localBackend.failed" };
  }
}

// ---- Unified + Backwards-Compatible sd-server / Provider Adapters ----

/** The engine's own description of itself. */
export function engineModelName(capabilities) {
  return capabilities?.model?.stem ?? capabilities?.model?.name ?? null;
}

function servedModes(capabilities) {
  return Array.isArray(capabilities?.supported_modes)
    ? capabilities.supported_modes
    : capabilities?.current_mode
      ? [capabilities.current_mode]
      : [];
}

function supportsMode(capabilities, mode) {
  return servedModes(capabilities).includes(mode);
}

function supportsImageEdit(capabilities) {
  const features =
    capabilities?.features_by_mode?.img_gen ?? capabilities?.features ?? {};
  return Boolean(features?.init_image);
}

/** Reads `/sdcpp/v1/capabilities`, the sd-server identity and feature set. */
export async function readEngineCapabilities(
  endpoint,
  { timeoutMs = 2500, fetch: fetchImpl } = {},
) {
  return localRequest(endpointUrl(endpoint, "/sdcpp/v1/capabilities"), {
    timeoutMs,
    fetch: fetchImpl,
  });
}

/**
 * True when a VOO Local Engine (unified daemon OR standalone `sd-server`)
 * answers on this endpoint.
 */
export async function pingVooEngine(
  endpoint,
  { timeoutMs = 2500, fetch: fetchImpl } = {},
) {
  // 1. Prefer unified VOO Local Engine `/health`
  try {
    const health = await fetchVooEngineHealth(endpoint, {
      timeoutMs,
      fetch: fetchImpl,
    });
    if (health?.ok && health?.service === VOO_LOCAL_ENGINE_SERVICE) {
      const capSnap = await fetchVooEngineCapabilities(endpoint, {
        timeoutMs,
        fetch: fetchImpl,
      }).catch(() => null);
      const modes = [];
      if (capSnap?.capabilities?.[VOO_LOCAL_CAPABILITY_ID.IMAGE]?.ready) {
        modes.push("img_gen");
      }
      if (capSnap?.capabilities?.[VOO_LOCAL_CAPABILITY_ID.THREE_D]?.ready) {
        modes.push("model3d");
      }
      return {
        ok: true,
        engine: "voo-local-engine",
        version: health.version,
        platform: health.platform,
        modelsRoot: health.modelsRoot,
        model:
          capSnap?.capabilities?.[VOO_LOCAL_CAPABILITY_ID.IMAGE]?.readyModels?.[0] ??
          capSnap?.capabilities?.[VOO_LOCAL_CAPABILITY_ID.THREE_D]?.readyModels?.[0] ??
          "voo-local-engine",
        modes: modes.length > 0 ? modes : null,
        capabilities: capSnap?.capabilities ?? null,
      };
    }
  } catch {
    // fall back to legacy standalone sd-server check
  }

  const capabilities = await readEngineCapabilities(endpoint, {
    timeoutMs,
    fetch: fetchImpl,
  });
  if (
    servedModes(capabilities).length === 0 ||
    !engineModelName(capabilities)
  ) {
    throw new LocalBackendError("localBackend.unreachable", { capabilities });
  }
  return {
    ok: true,
    engine: "sdcpp",
    model: engineModelName(capabilities),
    modes: capabilities?.supported_modes ?? null,
  };
}

export async function listVooEngineModels(
  endpoint,
  capability,
  { fetch: fetchImpl } = {},
) {
  if (capability === LOCAL_CAPABILITY.MODEL_3D_GENERATION) {
    return listVooEngine3dModels(endpoint, { fetch: fetchImpl });
  }

  try {
    const capSnap = await fetchVooEngineCapabilities(endpoint, {
      fetch: fetchImpl,
    });
    if (capSnap?.ok && capSnap?.service === VOO_LOCAL_ENGINE_SERVICE) {
      const readyImage = capSnap.capabilities?.[VOO_LOCAL_CAPABILITY_ID.IMAGE]?.readyModels ?? [];
      if (
        capability === LOCAL_CAPABILITY.IMAGE_GENERATION ||
        capability === LOCAL_CAPABILITY.IMAGE_EDIT
      ) {
        return readyImage;
      }
      if (capability === LOCAL_CAPABILITY.VIDEO_GENERATION) {
        return capSnap.capabilities?.[VOO_LOCAL_CAPABILITY_ID.VIDEO]?.readyModels ?? [];
      }
      return [];
    }
  } catch {
    // fall through to standalone sd-server
  }

  const capabilities = await readEngineCapabilities(endpoint, {
    fetch: fetchImpl,
  });
  const name = engineModelName(capabilities);
  const mode =
    capability === LOCAL_CAPABILITY.VIDEO_GENERATION ? "vid_gen" : "img_gen";
  if (!name || !supportsMode(capabilities, mode)) {
    return [];
  }
  if (
    capability === LOCAL_CAPABILITY.IMAGE_EDIT &&
    !supportsImageEdit(capabilities)
  ) {
    return [];
  }
  return [name];
}

export async function listVooEngine3dModels(
  endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
  { fetch: fetchImpl } = {},
) {
  const capSnap = await fetchVooEngineCapabilities(endpoint, { fetch: fetchImpl });
  if (!capSnap?.ok || !capSnap?.capabilities?.[VOO_LOCAL_CAPABILITY_ID.THREE_D]?.ready) {
    return [];
  }
  return capSnap.capabilities[VOO_LOCAL_CAPABILITY_ID.THREE_D].readyModels ?? [];
}

export async function submitVooEngine3dJob({
  endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
  image,
  request = {},
  token,
  fetch: fetchImpl,
} = {}) {
  const imageInput = image || request.imageDataUrl || request.image;
  if (!imageInput) {
    throw new LocalBackendError("hunyuan3d.imageRequired");
  }
  return submitVooUnifiedJob(
    {
      capability: VOO_LOCAL_CAPABILITY_ID.THREE_D,
      model: request.model || request.shapeSlot || "shape-small",
      input: {
        mode: request.texture ? "generate" : (request.mode || "shape"),
        shapeSlot: request.shapeSlot || request.model || "shape-small",
        paintSlot: request.paintSlot,
        imageDataUrl: imageInput,
        steps: request.steps,
        octree: request.octree,
        quantize: request.quantize,
        seed: request.seed,
        noSuperres: request.noSuperres,
      },
    },
    { endpoint, token, fetch: fetchImpl },
  );
}

export async function pollVooEngine3dJob({
  endpoint = VOO_ENGINE_DEFAULT_ENDPOINT,
  uid,
  token,
  fetch: fetchImpl,
} = {}) {
  const job = await pollVooUnifiedJob({ endpoint, uid, token, fetch: fetchImpl });
  const status = String(job?.status ?? "").toLowerCase();
  if (status === "completed") {
    const dataUrl =
      job?.result?.dataUrl ||
      (job?.result?.glbBase64
        ? `data:model/gltf-binary;base64,${job.result.glbBase64}`
        : null);
    if (!dataUrl) {
      throw new LocalBackendError("localBackend.noOutput", { job });
    }
    return { status: "completed", urls: [dataUrl], meta: job.result };
  }
  if (status === "failed" || status === "cancelled") {
    return {
      status: "failed",
      error: job?.error?.code ?? "localBackend.executionFailed",
      errorMessage: job?.error?.message ?? null,
    };
  }
  return {
    status: status === "queued" ? "pending" : "processing",
    phase: job?.phase || status || "processing",
    percent: job?.percent ?? 0,
  };
}

/** The `img_gen` body for one job; a source image turns it into an edit. */
export function buildEngineGenerationBody({ request = {}, image, mask } = {}) {
  const body = {
    prompt: request.prompt ?? "",
    negative_prompt: request.negative_prompt ?? "",
    output_format: "png",
  };
  if (typeof request.model === "string" && request.model.trim()) {
    body.model = request.model.trim();
  }
  const sizeMatch =
    typeof request.size === "string"
      ? request.size.trim().match(/^(\d+)\s*x\s*(\d+)$/i)
      : null;
  if (Number.isFinite(request.width)) body.width = Math.round(request.width);
  else if (sizeMatch) body.width = Math.round(Number(sizeMatch[1]));
  if (Number.isFinite(request.height)) body.height = Math.round(request.height);
  else if (sizeMatch) body.height = Math.round(Number(sizeMatch[2]));
  if (sizeMatch) {
    body.size = `${Math.round(Number(sizeMatch[1]))}x${Math.round(Number(sizeMatch[2]))}`;
  }
  if (Number.isFinite(request.seed)) body.seed = Math.round(request.seed);
  if (Number.isFinite(request.n)) {
    body.batch_count = Math.max(1, Math.round(request.n));
  }

  const sample = {};
  if (Number.isFinite(request.steps)) {
    sample.sample_steps = Math.round(request.steps);
  }
  if (Number.isFinite(request.cfg)) {
    sample.guidance = { txt_cfg: request.cfg };
  }
  if (Object.keys(sample).length > 0) body.sample_params = sample;

  if (image) {
    body.init_image = image;
    if (mask) body.mask_image = mask;
    if (Number.isFinite(request.strength)) body.strength = request.strength;
  }
  return body;
}

/** Queues one image job and resolves to the engine's job id. */
export async function submitVooEngineJob({
  endpoint,
  request,
  image,
  mask,
  token,
  fetch: fetchImpl,
} = {}) {
  const headers = await authHeaders(endpoint, { token, fetch: fetchImpl });
  const submitted = await localRequest(
    endpointUrl(endpoint, "/sdcpp/v1/img_gen"),
    {
      method: "POST",
      json: buildEngineGenerationBody({ request, image, mask }),
      headers,
      timeoutMs: 60000,
      fetch: fetchImpl,
    },
  );
  const uid = submitted?.id;
  if (typeof uid !== "string" || !uid.trim()) {
    throw new LocalBackendError("localBackend.submitRejected", { submitted });
  }
  return { uid };
}

/** The native video API accepts one sequence, optionally conditioned on images. */
export function buildEngineVideoBody({
  request = {},
  image,
  outputFormat = "avi",
} = {}) {
  const body = {
    prompt: request.prompt ?? "",
    negative_prompt: request.negative_prompt ?? "",
    output_format: outputFormat,
  };
  if (typeof request.model === "string" && request.model.trim()) {
    body.model = request.model.trim();
  }
  if (image) body.init_image = image;
  if (request.end_image) body.end_image = request.end_image;
  if (Number.isFinite(request.width)) body.width = Math.round(request.width);
  if (Number.isFinite(request.height)) body.height = Math.round(request.height);
  if (Number.isFinite(request.seed)) body.seed = Math.round(request.seed);
  if (Number.isFinite(request.steps) && request.steps > 0) {
    body.steps = Math.round(request.steps);
  }
  if (Number.isFinite(request.rough_mode)) {
    body.rough_mode = Math.max(0, Math.min(3, Math.round(request.rough_mode)));
  }
  if (Number.isFinite(request.fps) && request.fps > 0) {
    body.fps = Math.round(request.fps);
  }
  if (Number.isFinite(request.duration) && request.duration > 0) {
    const isH3 = /minimax-h3|h3-ncnn/i.test(String(request.model || ""));
    const fps = body.fps ?? (isH3 ? 24 : 16);
    body.video_frames = Math.max(1, Math.round(request.duration * fps));
  }
  return body;
}

export async function submitVooEngineVideoJob({
  endpoint,
  request,
  image,
  token,
  fetch: fetchImpl,
} = {}) {
  const capabilities = await readEngineCapabilities(endpoint, { fetch: fetchImpl });
  const formats =
    capabilities?.output_formats_by_mode?.vid_gen ??
    (capabilities?.current_mode === "vid_gen"
      ? capabilities.output_formats
      : []);
  const outputFormat =
    Array.isArray(formats) && formats.includes("webm") ? "webm" : "avi";
  const headers = await authHeaders(endpoint, { token, fetch: fetchImpl });
  const submitted = await localRequest(
    endpointUrl(endpoint, "/sdcpp/v1/vid_gen"),
    {
      method: "POST",
      json: buildEngineVideoBody({ request, image, outputFormat }),
      headers,
      timeoutMs: 60000,
      fetch: fetchImpl,
    },
  );
  if (typeof submitted?.id !== "string" || !submitted.id.trim()) {
    throw new LocalBackendError("localBackend.submitRejected", { submitted });
  }
  return { uid: submitted.id };
}

const JOB_STATUS = {
  queued: "pending",
  generating: "processing",
  processing: "processing",
};

export async function pollVooEngineJob({ endpoint, uid, token, fetch: fetchImpl } = {}) {
  if (typeof uid !== "string" || !uid.trim()) {
    throw new LocalBackendError("localBackend.unknownTask");
  }
  const headers = await authHeaders(endpoint, { token, fetch: fetchImpl });
  const job = await localRequest(
    endpointUrl(endpoint, `/sdcpp/v1/jobs/${encodeURIComponent(uid)}`),
    { headers, timeoutMs: 30000, fetch: fetchImpl },
  );
  const status = String(job?.status ?? "").toLowerCase();

  if (status === "completed") {
    const images = Array.isArray(job?.result?.images) ? job.result.images : [];
    const urls = images
      .map((image) =>
        typeof image?.b64_json === "string" && image.b64_json
          ? `data:image/png;base64,${image.b64_json}`
          : null,
      )
      .filter(Boolean);
    if (urls.length === 0) {
      throw new LocalBackendError("localBackend.noOutput", { job });
    }
    return { status: "completed", urls };
  }
  if (status === "failed" || status === "cancelled") {
    return {
      status: "failed",
      error: job?.error?.code ?? "localBackend.executionFailed",
      errorMessage: job?.error?.message ?? null,
    };
  }
  return {
    status: JOB_STATUS[status] ?? "processing",
    phase: status || "processing",
  };
}

export async function pollVooEngineVideoJob({ endpoint, uid, token, fetch: fetchImpl } = {}) {
  if (typeof uid !== "string" || !uid.trim()) {
    throw new LocalBackendError("localBackend.unknownTask");
  }
  const headers = await authHeaders(endpoint, { token, fetch: fetchImpl });
  const job = await localRequest(
    endpointUrl(endpoint, `/sdcpp/v1/jobs/${encodeURIComponent(uid)}`),
    { headers, timeoutMs: 30000, fetch: fetchImpl },
  );
  const status = String(job?.status ?? "").toLowerCase();
  if (status === "completed") {
    const base64 = job?.result?.b64_json;
    const format = job?.result?.output_format;
    const mime = {
      webm: "video/webm",
      avi: "video/x-msvideo",
      webp: "image/webp",
    }[format];
    if (typeof base64 !== "string" || !base64 || !mime) {
      throw new LocalBackendError("localBackend.noOutput", { job });
    }
    return { status: "completed", urls: [`data:${mime};base64,${base64}`] };
  }
  if (status === "failed" || status === "cancelled") {
    return {
      status: "failed",
      error: job?.error?.code ?? "localBackend.executionFailed",
      errorMessage: job?.error?.message ?? null,
    };
  }
  return {
    status: JOB_STATUS[status] ?? "processing",
    phase: status || "processing",
  };
}

/** Best-effort server-side cancel; the provider's Stop stays UI-driven. */
export async function cancelVooEngineJob({ endpoint, uid, token, fetch: fetchImpl } = {}) {
  if (typeof uid !== "string" || !uid.trim()) return { ok: false };
  try {
    const headers = await authHeaders(endpoint, { token, fetch: fetchImpl });
    await localRequest(
      endpointUrl(endpoint, `/sdcpp/v1/jobs/${encodeURIComponent(uid)}/cancel`),
      { method: "POST", headers, timeoutMs: 15000, fetch: fetchImpl },
    );
    return { ok: true };
  } catch (error) {
    return { ok: false, code: error?.code ?? "localBackend.failed" };
  }
}

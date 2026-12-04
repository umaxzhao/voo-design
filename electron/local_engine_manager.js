/**
 * Electron lifecycle manager & IPC bridge for the unified VOO Local Engine.
 *
 * Plan A behavior:
 *  - Probes whether a VOO Local Engine daemon is already running on localhost
 *    (e.g. launched by LaunchAgent or shared with the Web browser). If so,
 *    reuses it directly instead of spawning a second process.
 *  - If not running, starts an embedded VOO Local Engine daemon on demand on
 *    127.0.0.1:1234 (or configured port) using the shared models root.
 *  - Exposes IPC handlers for status, start/stop, storage directory selection,
 *    and authenticated loopback HTTP proxying.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createLocalEngineServer } from "./local_engine_server.js";
import { isAuthorizedSender } from "./ipc_auth.js";
import {
  VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT,
  VOO_LOCAL_ENGINE_DEFAULT_HOST,
  VOO_LOCAL_ENGINE_DEFAULT_PORT,
  VOO_LOCAL_ENGINE_IPC_CHANNEL,
  VOO_LOCAL_ENGINE_SERVICE,
} from "../src/shared/local_engine_contract.js";
import { isLoopbackUrl } from "../src/shared/local_transport.js";

function normaliseBase(endpoint) {
  return String(endpoint || VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT)
    .trim()
    .replace(/\/+$/, "");
}

function parseEndpointHostPort(endpoint) {
  try {
    const parsed = new URL(normaliseBase(endpoint));
    const port = parsed.port
      ? Number(parsed.port)
      : parsed.protocol === "https:"
        ? 443
        : 80;
    return {
      host: parsed.hostname || VOO_LOCAL_ENGINE_DEFAULT_HOST,
      port: Number.isInteger(port) && port > 0 ? port : VOO_LOCAL_ENGINE_DEFAULT_PORT,
    };
  } catch {
    return {
      host: VOO_LOCAL_ENGINE_DEFAULT_HOST,
      port: VOO_LOCAL_ENGINE_DEFAULT_PORT,
    };
  }
}

export function createLocalEngineManager({
  app = {},
  env = process.env,
  endpoint,
  stateDir = null,
  modelsRoot,
  fetchImpl = globalThis.fetch,
  createServer = createLocalEngineServer,
} = {}) {
  const baseEndpoint = normaliseBase(
    endpoint ?? env.VOO_LOCAL_ENGINE_ENDPOINT ?? VOO_LOCAL_ENGINE_DEFAULT_ENDPOINT,
  );
  const { host, port } = parseEndpointHostPort(baseEndpoint);
  const configuredModelsRoot =
    modelsRoot !== undefined ? modelsRoot : (env.VOO_LOCAL_ENGINE_MODELS_DIR || undefined);

  function resolveStateDir() {
    if (stateDir) return stateDir;
    if (env.VOO_LOCAL_ENGINE_STATE_DIR) return env.VOO_LOCAL_ENGINE_STATE_DIR;
    try {
      const userData = app?.getPath?.("userData");
      if (userData) return path.join(userData, "local-engine");
    } catch {
      // non-Electron context
    }
    return path.join(os.homedir(), ".voo-local-engine");
  }

  let managedServer = null;
  let externalToken = null;
  let activeEndpoint = baseEndpoint;

  async function probeEndpoint(target = activeEndpoint, timeoutMs = 1800) {
    try {
      const resp = await fetchImpl(`${normaliseBase(target)}/health`, {
        method: "GET",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) return null;
      const health = await resp.json();
      if (health?.ok && health?.service === VOO_LOCAL_ENGINE_SERVICE) {
        return health;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function readLocalTokenFromDisk() {
    const tokenFile = path.join(resolveStateDir(), "auth-token");
    try {
      if (fs.existsSync(tokenFile)) {
        const value = fs.readFileSync(tokenFile, "utf8").trim();
        if (value.length >= 16) return value;
      }
    } catch {
      // ignore
    }
    return null;
  }

  async function ensureToken(target = activeEndpoint) {
    if (managedServer) return managedServer.getToken();
    if (externalToken) return externalToken;
    const diskToken = await readLocalTokenFromDisk();
    if (diskToken) {
      externalToken = diskToken;
      return externalToken;
    }
    try {
      const resp = await fetchImpl(`${normaliseBase(target)}/auth/handshake`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Voo-Client": "desktop",
        },
        body: JSON.stringify({ client: "desktop" }),
        signal: AbortSignal.timeout(3000),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.token) {
          externalToken = data.token;
          return externalToken;
        }
      }
    } catch {
      // fall through
    }
    return null;
  }

  async function getStatus() {
    const health = await probeEndpoint(activeEndpoint);
    const serving = Boolean(health);
    const mode = managedServer ? "managed" : serving ? "reused" : "stopped";
    let capabilities = null;
    let models = null;

    if (serving) {
      try {
        const [capRes, modRes] = await Promise.all([
          fetchImpl(`${normaliseBase(activeEndpoint)}/capabilities`, {
            signal: AbortSignal.timeout(2500),
          }),
          fetchImpl(`${normaliseBase(activeEndpoint)}/models`, {
            signal: AbortSignal.timeout(2500),
          }),
        ]);
        if (capRes.ok) capabilities = await capRes.json();
        if (modRes.ok) models = await modRes.json();
      } catch {
        // partial info is fine
      }
    } else {
      // Inspect on-disk models even when stopped so `statusAllowsStart` can
      // check `{ runtime: { installed }, models: [{ id, installed }] }` accurately
      // without triggering an unexpected multi-GB download.
      try {
        const inspector = createServer({
          host,
          port,
          stateDir: resolveStateDir(),
          modelsRoot: configuredModelsRoot,
          resourcesPath: process.resourcesPath || null,
          env,
          idleCheckIntervalMs: 0,
        });
        models = inspector.getModelsSnapshot?.() ?? null;
        capabilities = inspector.getCapabilitiesSnapshot?.() ?? null;
        await inspector.stop?.();
      } catch {
        // non-fatal if inspector is a stub in tests
      }
    }

    const modelList = Array.isArray(models?.models) ? models.models : [];
    const activeModelId =
      modelList.find(
        (m) =>
          m?.installed &&
          Array.isArray(m?.capabilities) &&
          (m.capabilities.includes("image-edit") ||
            m.capabilities.includes("image-generation")),
      )?.id ??
      modelList.find(
        (m) =>
          m?.installed &&
          Array.isArray(m?.capabilities) &&
          m.capabilities.includes("model3d-generation"),
      )?.id ??
      null;

    // Deliberately omit a top-level `installed` boolean so `statusAllowsStart`
    // evaluates `runtime.installed` + `models[].installed` accurately.
    return {
      ok: true,
      serving,
      mode,
      activeModelId,
      endpoint: activeEndpoint,
      token: serving ? await ensureToken(activeEndpoint) : null,
      health,
      capabilities: capabilities?.capabilities ?? null,
      runtimes: capabilities?.runtimes ?? health?.runtimes ?? null,
      modelsRoot: models?.modelsRoot ?? health?.modelsRoot ?? null,
      models: modelList,
      runtime: {
        installed: true,
        serving,
        mode,
      },
    };
  }

  async function ensureRunning() {
    // 1. Reuse already running daemon (shared with Web or LaunchAgent)
    const existing = await probeEndpoint(activeEndpoint);
    if (existing) {
      return await getStatus();
    }

    // 2. Start embedded unified daemon on demand
    if (!managedServer) {
      managedServer = createServer({
        host,
        port,
        stateDir: resolveStateDir(),
        modelsRoot: configuredModelsRoot,
        resourcesPath: process.resourcesPath || null,
        env,
      });
    }
    try {
      const started = await managedServer.start();
      activeEndpoint = started.endpoint;
      externalToken = started.token;
      return await getStatus();
    } catch (error) {
      if (error?.code === "EADDRINUSE") {
        managedServer = null;
        const reused = await probeEndpoint(activeEndpoint);
        if (reused) return await getStatus();
      }
      return {
        ok: false,
        code: "localEngine.startFailed",
        detail: String(error?.message || error),
      };
    }
  }

  async function stop() {
    if (!managedServer) {
      return {
        ok: true,
        stopped: false,
        reason: "external_service_not_owned_by_app",
      };
    }
    await managedServer.stop();
    managedServer = null;
    externalToken = null;
    return { ok: true, stopped: true };
  }

  async function setStorageDir(modelsRoot) {
    const running = await ensureRunning();
    if (!running?.ok) return running;
    const token = await ensureToken(activeEndpoint);
    const resp = await fetchImpl(`${normaliseBase(activeEndpoint)}/models/storage`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ modelsRoot }),
      signal: AbortSignal.timeout(5000),
    });
    const data = await resp.json().catch(() => ({ ok: false, error: "bad_response" }));
    if (!resp.ok || !data?.ok) {
      return { ok: false, code: data?.error || "localEngine.storageUpdateFailed", detail: data?.detail };
    }
    return {
      ok: true,
      modelsRoot: data.modelsRoot,
      status: await getStatus(),
    };
  }

  async function proxyLoopbackRequest(request = {}) {
    const {
      url,
      method = "GET",
      json = null,
      headers = {},
      expect = "json",
      timeoutMs = 30000,
    } = request;

    if (!isLoopbackUrl(url)) {
      return { ok: false, code: "localBackend.notLoopback", detail: { url } };
    }

    const reqHeaders = { ...headers };
    if (json && !reqHeaders["Content-Type"]) {
      reqHeaders["Content-Type"] = "application/json";
    }
    if (!reqHeaders.Authorization && url.startsWith(normaliseBase(activeEndpoint))) {
      const token = await ensureToken(activeEndpoint);
      if (token) reqHeaders.Authorization = `Bearer ${token}`;
    }

    try {
      const response = await fetchImpl(url, {
        method,
        headers: Object.keys(reqHeaders).length > 0 ? reqHeaders : undefined,
        body: json ? JSON.stringify(json) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        return {
          ok: false,
          code: response.status === 401 ? "localBackend.unauthorized" : "localBackend.httpError",
          detail: {
            url,
            status: response.status,
            body: await response.text().catch(() => ""),
          },
        };
      }
      if (expect === "bytes") {
        const buf = Buffer.from(await response.arrayBuffer());
        return { ok: true, base64: buf.toString("base64") };
      }
      return { ok: true, json: await response.json() };
    } catch (error) {
      return {
        ok: false,
        code: "localBackend.unreachable",
        detail: { url, cause: String(error) },
      };
    }
  }

  return {
    getStatus,
    ensureRunning,
    start: ensureRunning,
    stop,
    setStorageDir,
    proxyLoopbackRequest,
    dispose: stop,
  };
}

export function registerLocalEngineIpc(
  ipcMain,
  { app = {}, dialog = null, getWindow = () => null, isAuthorized = isAuthorizedSender, manager: injectedManager = null } = {},
) {
  const manager = injectedManager || createLocalEngineManager({ app });

  ipcMain.handle(VOO_LOCAL_ENGINE_IPC_CHANNEL.STATUS, async () => {
    return await manager.getStatus();
  });

  ipcMain.handle(VOO_LOCAL_ENGINE_IPC_CHANNEL.ENSURE_RUNNING, async (event) => {
    if (!isAuthorized(event)) return { ok: false, code: "localEngine.unauthorized" };
    return await manager.ensureRunning();
  });

  ipcMain.handle(VOO_LOCAL_ENGINE_IPC_CHANNEL.START, async (event) => {
    if (!isAuthorized(event)) return { ok: false, code: "localEngine.unauthorized" };
    return await manager.start();
  });

  ipcMain.handle(VOO_LOCAL_ENGINE_IPC_CHANNEL.STOP, async (event) => {
    if (!isAuthorized(event)) return { ok: false, code: "localEngine.unauthorized" };
    return await manager.stop();
  });

  ipcMain.handle(VOO_LOCAL_ENGINE_IPC_CHANNEL.SET_STORAGE_DIR, async (event, modelsRoot) => {
    if (!isAuthorized(event)) return { ok: false, code: "localEngine.unauthorized" };
    return await manager.setStorageDir(modelsRoot);
  });

  ipcMain.handle(VOO_LOCAL_ENGINE_IPC_CHANNEL.CHOOSE_STORAGE_DIR, async (event) => {
    if (!isAuthorized(event)) return { ok: false, code: "localEngine.unauthorized" };
    if (!dialog?.showOpenDialog) return { ok: false, code: "localEngine.dialogUnavailable" };
    const win = getWindow?.() || undefined;
    const result = await dialog.showOpenDialog(win, {
      title: "Select VOO Local Engine Models Directory",
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || !result.filePaths?.length) {
      return { ok: false, canceled: true };
    }
    return await manager.setStorageDir(result.filePaths[0]);
  });

  ipcMain.handle(VOO_LOCAL_ENGINE_IPC_CHANNEL.REQUEST, async (event, request) => {
    if (!isAuthorized(event)) return { ok: false, code: "localEngine.unauthorized" };
    return await manager.proxyLoopbackRequest(request);
  });

  return manager;
}

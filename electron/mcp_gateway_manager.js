/**
 * Lifecycle manager for the in-app MCP HTTP gateway.
 *
 * - Persists enabled/port/token and recent errors in a 0600 JSON file.
 * - Starts on demand and re-starts enabled gateways after the app restarts.
 * - Reports EADDRINUSE and other startup failures to the settings UI.
 * - Never writes the bearer token to logs; error text is redacted.
 */

import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { startMcpHttpServer } from "../scripts/mcp-http-server.mjs";

export const MCP_GATEWAY_DEFAULT_PORT = 8787;
export const MCP_GATEWAY_DEFAULT_HOST = "127.0.0.1";
export const MCP_GATEWAY_MAX_ERRORS = 10;
export const MCP_GATEWAY_MAX_AUDIT = 50;
export const MCP_GATEWAY_AUDIT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const MCP_GATEWAY_IPC_CHANNEL = Object.freeze({
  STATUS: "mcpGateway:status",
  SET_ENABLED: "mcpGateway:setEnabled",
  SET_PORT: "mcpGateway:setPort",
  ROTATE_TOKEN: "mcpGateway:rotateToken",
  SET_SCOPE: "mcpGateway:setScope",
  CLEAR_AUDIT: "mcpGateway:clearAudit",
  EXPORT_AUDIT: "mcpGateway:exportAudit",
  CHECK_CANVAS: "mcpGateway:checkCanvas",
});

function newToken() {
  return randomBytes(24).toString("hex");
}

function maskToken(token) {
  if (!token) return "";
  return `${token.slice(0, 4)}…${token.slice(-4)}`;
}

export const MCP_GATEWAY_SCOPES = Object.freeze(["read", "write"]);

function normalizeScope(value) {
  return MCP_GATEWAY_SCOPES.includes(value) ? value : "read";
}

function defaultState() {
  return { enabled: false, port: MCP_GATEWAY_DEFAULT_PORT, token: newToken(), scope: "read", recentErrors: [], audit: [] };
}

/** Keep only whitelisted metadata; never store arguments, token or document text. */
export function sanitizeAudit(entries, nowMs = Date.now()) {
  const cutoff = nowMs - MCP_GATEWAY_AUDIT_MAX_AGE_MS;
  return (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry && typeof entry === "object")
    .map((entry) => ({
      at: typeof entry.at === "string" && !Number.isNaN(Date.parse(entry.at)) ? new Date(entry.at).toISOString() : new Date(nowMs).toISOString(),
      tool: typeof entry.tool === "string" ? entry.tool.slice(0, 80) : "unknown",
      scope: entry.scope === "write" ? "write" : "read",
      ok: Boolean(entry.ok),
      durationMs: Number.isFinite(entry.durationMs) ? Math.max(0, Math.round(entry.durationMs)) : 0,
      errorCode: typeof entry.errorCode === "string" && /^[a-zA-Z0-9_.-]{1,40}$/.test(entry.errorCode) ? entry.errorCode : null,
    }))
    .filter((entry) => Date.parse(entry.at) >= cutoff)
    .slice(0, MCP_GATEWAY_MAX_AUDIT);
}

function readState(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    const port = Number(parsed?.port);
    return {
      enabled: Boolean(parsed?.enabled),
      port: Number.isInteger(port) && port > 0 && port < 65536 ? port : MCP_GATEWAY_DEFAULT_PORT,
      token: typeof parsed?.token === "string" && parsed.token ? parsed.token : newToken(),
      scope: normalizeScope(parsed?.scope),
      recentErrors: Array.isArray(parsed?.recentErrors) ? parsed.recentErrors.slice(0, MCP_GATEWAY_MAX_ERRORS) : [],
      audit: sanitizeAudit(parsed?.audit),
    };
  } catch {
    return defaultState();
  }
}

export function createMcpGatewayManager({
  stateFile,
  host = MCP_GATEWAY_DEFAULT_HOST,
  startServer = startMcpHttpServer,
  now = () => Date.now(),
} = {}) {
  if (!stateFile) throw new Error("stateFile is required");
  let state = readState(stateFile);
  let runtime = null;
  let startedAt = null;
  let starting = null;
  let canvasConnected = null;
  let lastCanvasCheckAt = null;
  let requestId = 0;

  const persist = () => {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true, mode: 0o700 });
    fs.writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    try { fs.chmodSync(stateFile, 0o600); } catch {}
  };

  const redact = (value) => {
    let text = String(value ?? "");
    if (state.token) text = text.split(state.token).join("[redacted]");
    return text.replace(/Bearer\s+[^\s"']+/gi, "Bearer [redacted]");
  };

  const recordError = (code, message) => {
    state.recentErrors = [
      { at: new Date(now()).toISOString(), code: String(code || "mcpGateway.error"), message: redact(message) },
      ...state.recentErrors,
    ].slice(0, MCP_GATEWAY_MAX_ERRORS);
    persist();
  };

  const status = () => ({
    enabled: state.enabled,
    running: Boolean(runtime),
    host,
    port: runtime?.server?.address?.()?.port ?? state.port,
    url: `http://${host}:${runtime?.server?.address?.()?.port ?? state.port}/mcp`,
    token: state.token,
    tokenMasked: maskToken(state.token),
    scope: state.scope,
    canvasConnected,
    lastCanvasCheckAt,
    startedAt,
    recentErrors: state.recentErrors,
    audit: state.audit,
    auditLimit: MCP_GATEWAY_MAX_AUDIT,
  });

  function recordAudit(entry) {
    const [clean] = sanitizeAudit([{ ...entry, at: new Date(now()).toISOString() }], now());
    if (!clean) return;
    state.audit = [clean, ...state.audit].slice(0, MCP_GATEWAY_MAX_AUDIT);
    persist();
  }

  async function clearAudit() {
    state.audit = [];
    persist();
    return status();
  }

  function exportAudit() {
    return {
      version: 1,
      exportedAt: new Date(now()).toISOString(),
      auditLimit: MCP_GATEWAY_MAX_AUDIT,
      retentionDays: Math.round(MCP_GATEWAY_AUDIT_MAX_AGE_MS / (24 * 60 * 60 * 1000)),
      entries: sanitizeAudit(state.audit, now()),
    };
  }

  async function start() {
    if (runtime) return status();
    if (starting) return starting;
    starting = (async () => {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        try {
          runtime = await startServer({
            port: state.port,
            host,
            token: state.token,
            getToken: () => state.token,
            getScope: () => state.scope,
            onToolCall: (entry) => recordAudit(entry),
          });
          startedAt = new Date(now()).toISOString();
          canvasConnected = null;
          lastCanvasCheckAt = null;
          return status();
        } catch (error) {
          runtime = null;
          // Isolated candidates must not fight a gateway from another identifier.
          if (error?.code === "EADDRINUSE" && state.port < 65535) {
            state.port += 1;
            persist();
            continue;
          }
          recordError(error?.code || "mcpGateway.startFailed", error?.message || String(error));
          return status();
        }
      }
      recordError("EADDRINUSE", `No free port found starting at ${state.port}`);
      return status();
    })();
    try { return await starting; } finally { starting = null; }
  }

  async function stop() {
    if (runtime) {
      try { await runtime.close(); } catch (error) { recordError(error?.code || "mcpGateway.stopFailed", error?.message); }
      runtime = null;
    }
    startedAt = null;
    canvasConnected = null;
    return status();
  }

  async function setEnabled(enabled) {
    state.enabled = Boolean(enabled);
    persist();
    return state.enabled ? start() : stop();
  }

  async function setPort(port) {
    const next = Number(port);
    if (!Number.isInteger(next) || next <= 0 || next > 65535) {
      recordError("mcpGateway.invalidPort", `Invalid port: ${port}`);
      return status();
    }
    state.port = next;
    persist();
    if (runtime) {
      await stop();
      if (state.enabled) await start();
    }
    return status();
  }

  async function setScope(scope) {
    if (!MCP_GATEWAY_SCOPES.includes(scope)) {
      recordError("mcpGateway.invalidScope", `Invalid scope: ${scope}`);
      return status();
    }
    state.scope = scope;
    persist();
    return status();
  }

  async function rotateToken() {
    // The running gateway reads the token per request, so no restart is
    // needed and in-flight calls keep their original authorization.
    state.token = newToken();
    persist();
    return status();
  }

  async function checkCanvas() {
    if (!runtime) {
      canvasConnected = false;
      lastCanvasCheckAt = new Date(now()).toISOString();
      return status();
    }
    try {
      const reply = await runtime.request({
        jsonrpc: "2.0",
        id: `status-${++requestId}`,
        method: "tools/call",
        params: { name: "voo_status", arguments: {} },
      });
      const text = reply?.result?.content?.find?.((item) => item.type === "text")?.text;
      canvasConnected = Boolean(JSON.parse(text || "{}")?.canvasConnected);
      lastCanvasCheckAt = new Date(now()).toISOString();
    } catch (error) {
      canvasConnected = false;
      lastCanvasCheckAt = new Date(now()).toISOString();
      recordError(error?.code || "mcpGateway.canvasCheckFailed", error?.message);
    }
    return status();
  }

  async function init() {
    if (state.enabled) await start();
    return status();
  }

  async function dispose() {
    await stop();
  }

  return { init, start, stop, setEnabled, setPort, setScope, rotateToken, clearAudit, exportAudit, checkCanvas, status, dispose };
}

export function registerMcpGatewayIpc(ipcMain, { app, isAuthorized = () => true } = {}) {
  const stateFile = path.join(app.getPath("userData"), "mcp-gateway.json");
  const manager = createMcpGatewayManager({ stateFile });
  void manager.init();
  ipcMain.handle(MCP_GATEWAY_IPC_CHANNEL.STATUS, (event) => isAuthorized(event) ? manager.status() : null);
  ipcMain.handle(MCP_GATEWAY_IPC_CHANNEL.SET_ENABLED, (event, enabled) => isAuthorized(event) ? manager.setEnabled(enabled) : null);
  ipcMain.handle(MCP_GATEWAY_IPC_CHANNEL.SET_PORT, (event, port) => isAuthorized(event) ? manager.setPort(port) : null);
  ipcMain.handle(MCP_GATEWAY_IPC_CHANNEL.ROTATE_TOKEN, (event) => isAuthorized(event) ? manager.rotateToken() : null);
  ipcMain.handle(MCP_GATEWAY_IPC_CHANNEL.SET_SCOPE, (event, scope) => isAuthorized(event) ? manager.setScope(scope) : null);
  ipcMain.handle(MCP_GATEWAY_IPC_CHANNEL.CLEAR_AUDIT, (event) => isAuthorized(event) ? manager.clearAudit() : null);
  ipcMain.handle(MCP_GATEWAY_IPC_CHANNEL.EXPORT_AUDIT, (event) => isAuthorized(event) ? manager.exportAudit() : null);
  ipcMain.handle(MCP_GATEWAY_IPC_CHANNEL.CHECK_CANVAS, (event) => isAuthorized(event) ? manager.checkCanvas() : null);
  return manager;
}

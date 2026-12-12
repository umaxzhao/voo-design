import { WebSocket } from "ws";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { CLI_BRIDGE_CHANNEL as C, CLI_BRIDGE_DEFAULT_PORT, canvasToolTimeoutMs } from "../../src/shared/cli_bridge_protocol.js";
import { readBridgeToken } from "../../src/shared/cli_bridge_token.js";
import {
  createStandaloneDocumentSession,
  resolveStandaloneDocumentPath,
  resolveStandaloneMode,
  standaloneToolCatalog,
} from "../../src/shared/standalone_document_session.js";
import { buildMcpTools } from "./tool_catalog.js";

const COMPANION_CANVAS_URL = process.env.VOO_MCP_CANVAS_URL || "https://voo.run/editor/?mcp=1";

function openUrlInBrowser(url) {
  try {
    const cmd = process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
    const child = spawn(cmd[0], cmd[1], { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export const BRIDGE_AUTH_ERROR_MESSAGE =
  "VOO bridge rejected the token. Restart the VOO desktop app so the token file is refreshed.";

export function isAuthError(error) {
  if (!error) return false;
  if (error.statusCode === 401 || error.statusCode === 403) return true;
  if (typeof error.message === "string") {
    return (
      error.message === BRIDGE_AUTH_ERROR_MESSAGE ||
      error.message.includes("401") ||
      error.message.includes("403") ||
      error.message.toLowerCase().includes("unauthorized")
    );
  }
  return false;
}

export function isConnectionRefused(error) {
  if (!error) return false;
  return (
    error.code === "ECONNREFUSED" ||
    (typeof error.message === "string" && error.message.includes("ECONNREFUSED"))
  );
}

export function resolveBridgeToken() {
  const token = process.env.VOO_CLI_BRIDGE_TOKEN || readBridgeToken();
  if (!token) {
    throw new Error("VOO bridge token not found. Start the VOO desktop app or npm run bridge.");
  }
  return token;
}

export function connect(port, token = resolveBridgeToken()) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    const succeed = (ws) => {
      if (settled) return;
      settled = true;
      resolve(ws);
    };

    const socket = new WebSocket(`ws://127.0.0.1:${port}`, {
      // Loopback should answer quickly, but a busy host can hold the main
      // process event loop long enough to blow a 2s budget. 5s still fails fast
      // on a dead bridge; VOO_MCP_HANDSHAKE_TIMEOUT overrides it (loaded CI).
      handshakeTimeout: Number(process.env.VOO_MCP_HANDSHAKE_TIMEOUT ?? 5000),
      headers: { "x-voo-cli-bridge-token": token },
    });
    socket.on("error", () => {});
    socket.once("unexpected-response", (req, res) => {
      req.destroy();
      try { socket.terminate(); } catch {}
      const status = res.statusCode;
      if (status === 401 || status === 403) {
        fail(new Error(BRIDGE_AUTH_ERROR_MESSAGE));
      } else {
        const err = new Error(`Unexpected server response: ${status}`);
        err.statusCode = status;
        fail(err);
      }
    });
    socket.once("error", (err) => {
      if (isAuthError(err)) {
        fail(new Error(BRIDGE_AUTH_ERROR_MESSAGE));
      } else {
        fail(err);
      }
    });
    socket.once("open", () => succeed(socket));
  });
}

function createBridgeClient() {
  let connection;
  let socket;
  let nextId = 0;
  let closed = false;
  const pending = new Map();
  async function ready() {
    if (closed) throw new Error("MCP server closed");
    if (connection) return connection;
    connection = (async () => {
      const token = resolveBridgeToken();
      const port = Number(process.env.VOO_CLI_BRIDGE_PORT || CLI_BRIDGE_DEFAULT_PORT);
      try {
        socket = await connect(port, token);
      } catch (connectError) {
        if (isAuthError(connectError)) {
          throw (connectError.message === BRIDGE_AUTH_ERROR_MESSAGE
            ? connectError
            : new Error(BRIDGE_AUTH_ERROR_MESSAGE));
        }
        if (!isConnectionRefused(connectError)) {
          throw connectError;
        }
        throw new Error("VOO bridge is not running. Start VOO Design or npm run bridge, then retry the tool call.");
      }
      socket.on("message", (data) => {
        let frame;
        try { frame = JSON.parse(data.toString()); } catch { return; }
        if (frame.type !== "result") return;
        pending.get(frame.id)?.finish(frame.ok ? null : new Error(frame.error), frame.value);
      });
      socket.once("close", () => {
        connection = null;
        for (const call of pending.values()) call.finish(new Error("Bridge disconnected"));
      });
      if (closed) { socket.close(); throw new Error("MCP server closed"); }
      return socket;
    })().catch((error) => { connection = null; throw error; });
    return connection;
  }
  return {
    ready,
    async call(name, args) {
      const ws = await ready();
      return new Promise((resolve, reject) => {
        const id = `stdio_${++nextId}`;
        const finish = (error, value) => {
          clearTimeout(timer);
          pending.delete(id);
          if (error) reject(error); else resolve(value);
        };
        const timer = setTimeout(() => finish(new Error("Tool execution timeout")), canvasToolTimeoutMs(name, args) + 5_000);
        pending.set(id, { finish });
        try {
          ws.send(JSON.stringify({ type: "invoke", id,
            channel: name === "voo_status" ? C.MCP_STATUS : C.MCP_CALL,
            args: name === "voo_status" ? [] : [name, args] }));
        } catch (error) { finish(error); }
      });
    },
    async close() {
      closed = true;
      await connection?.catch(() => {});
      for (const call of pending.values()) call.finish(new Error("MCP server closed"));
      socket?.close();
    },
  };
}

export const VOO_RESOURCES = Object.freeze([
  {
    uri: "voo://canvas/tree",
    name: "Canvas Layer Tree",
    description: "Hierarchical layer structure and metadata of the active VOO canvas.",
    mimeType: "application/json",
  },
  {
    uri: "voo://canvas/selection",
    name: "Selected Layers",
    description: "Details and properties of currently selected layers on the canvas.",
    mimeType: "application/json",
  },
  {
    uri: "voo://canvas/preview.png",
    name: "Canvas Screenshot",
    description: "Current visual render of the canvas as a PNG image.",
    mimeType: "image/png",
  },
  {
    uri: "voo://canvas/status",
    name: "Canvas Status",
    description: "Connection and document status of the active VOO canvas.",
    mimeType: "application/json",
  },
]);

function toolContent(name, value) {
  const images = [];
  const text = JSON.stringify(value ?? null, (key, item) => {
    if (["capture_canvas", "export_layers"].includes(name) && key === "dataUrl" &&
        typeof item === "string" && item.startsWith("data:image/png;base64,")) {
      images.push({ type: "image", data: item.slice(22), mimeType: "image/png" });
      return undefined;
    }
    return item;
  });
  return [{ type: "text", text }, ...images];
}

/** Newline-delimited JSON-RPC; injected tools keep tests independent of sockets. */
export function createMcpStdioServer({
  input, output, callTool, localSession, listTools = buildMcpTools,
  autoOpenCanvas = process.env.VOO_MCP_AUTO_OPEN_CANVAS === "1",
  canvasWaitMs = 8_000,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
}) {
  let clientProtocolVersion = "2025-06-18";
  const availableTools = async () => {
    const tools = await listTools();
    return localSession ? standaloneToolCatalog(tools) : tools;
  };
  const bridge = callTool || localSession ? null : createBridgeClient();
  const rawInvoke = callTool || (localSession
    ? (name, args) => localSession.call(name, args)
    : bridge.call);
  let lastAutoOpenAt = 0;
  async function invoke(name, args) {
    try {
      return await rawInvoke(name, args);
    } catch (error) {
      // A canvas that is reconnecting briefly (page reload, socket retry)
      // should not fail the first tool call; wait for it within a fixed budget.
      if (name !== "voo_status" && error?.message === "mcp.noCanvas" && canvasWaitMs > 0) {
        const deadline = now() + canvasWaitMs;
        while (now() < deadline) {
          await sleep(200);
          try {
            const status = await rawInvoke("voo_status", {});
            if (status?.canvasConnected) return await rawInvoke(name, args);
          } catch {
            // Keep waiting until the deadline.
          }
        }
      }
      if (localSession || !autoOpenCanvas || name === "voo_status" || error?.message !== "mcp.noCanvas") {
        throw error;
      }
      const openedAt = now();
      if (openedAt - lastAutoOpenAt > 30_000) {
        lastAutoOpenAt = openedAt;
        openUrlInBrowser(COMPANION_CANVAS_URL);
      }
      const deadline = now() + 12_000;
      while (now() < deadline) {
        await sleep(500);
        try {
          const status = await rawInvoke("voo_status", {});
          if (status?.canvasConnected) {
            return await rawInvoke(name, args);
          }
        } catch {
          // Keep polling until deadline.
        }
      }
      throw new Error(`Opened ${COMPANION_CANVAS_URL} in your browser, waiting for the canvas to finish loading. Retry the tool call once the editor appears.`);
    }
  }
  const lines = createInterface({ input, crlfDelay: Infinity });
  const send = (id, result, error) => output.write(JSON.stringify({ jsonrpc: "2.0", id,
    ...(error ? { error } : { result }) }) + "\n");
  async function handle(frame) {
    if (!frame || frame.jsonrpc !== "2.0" || typeof frame.method !== "string") {
      send(frame?.id ?? null, null, { code: -32600, message: "Invalid Request" });
      return;
    }
    if (!Object.hasOwn(frame, "id")) return;
    const { id, method, params = {} } = frame;
    try {
      switch (method) {
        case "initialize":
          clientProtocolVersion = params.protocolVersion || "2025-06-18";
          return send(id, { protocolVersion: clientProtocolVersion,
            capabilities: { tools: {}, resources: {} }, serverInfo: { name: "voo", version: "1.0.0" } });
        case "ping": return send(id, {});
        case "tools/list": return send(id, { tools: await availableTools() });
        case "resources/list": return send(id, { resources: VOO_RESOURCES });
        case "resources/templates/list": return send(id, { resourceTemplates: [] });
        case "resources/read": {
          try {
            const uri = params?.uri;
            if (typeof uri !== "string") throw new Error("Resource URI is required");
            let content;
            switch (uri) {
              case "voo://canvas/tree": {
                const value = await invoke("inspect_layer_tree", {});
                content = { uri, mimeType: "application/json", text: JSON.stringify(value ?? null) };
                break;
              }
              case "voo://canvas/selection": {
                const value = await invoke("describe_selection", {});
                content = { uri, mimeType: "application/json", text: JSON.stringify(value ?? null) };
                break;
              }
              case "voo://canvas/preview.png": {
                const value = await invoke("capture_canvas", {});
                let blob = "";
                const dataUrl = value?.dataUrl || (Array.isArray(value?.nested) && value.nested[0]?.dataUrl);
                if (typeof dataUrl === "string" && dataUrl.startsWith("data:image/png;base64,")) {
                  blob = dataUrl.slice(22);
                }
                content = { uri, mimeType: "image/png", blob };
                break;
              }
              case "voo://canvas/status": {
                const value = await invoke("voo_status", {});
                content = { uri, mimeType: "application/json", text: JSON.stringify(value ?? null) };
                break;
              }
              default:
                return send(id, null, { code: -32602, message: `Unknown resource: ${uri}` });
            }
            return send(id, { contents: [content] });
          } catch (error) {
            const text = error.message === "mcp.noCanvas"
              ? "No VOO canvas is connected. Open https://voo.run/editor/?mcp=1 in your browser (or open the VOO Create desktop app) and retry."
              : error.message || "Failed to read resource";
            return send(id, { isError: true, content: [{ type: "text", text }] });
          }
        }
        case "tools/call": {
          try {
            if (typeof params.name !== "string") throw new Error("Tool name is required");
            const advertisedTools = await availableTools();
            const recognizedTools = localSession ? await listTools() : advertisedTools;
            if (!advertisedTools.some((tool) => tool.name === params.name) &&
                !recognizedTools.some((tool) => tool.name === params.name)) {
              throw new Error(`Unknown tool: ${params.name}`);
            }
            const value = await invoke(params.name, params.arguments ?? {});
            const content = toolContent(params.name, value);
            // Capture is already the shared post-generation verification step.
            // Offer the same live source without creating another editor.
            if (["capture_canvas", "voo_status"].includes(params.name) &&
                /^\d{4}-\d{2}-\d{2}$/.test(clientProtocolVersion) && clientProtocolVersion >= "2025-06-18") {
              const status = value;
              if (typeof status?.previewUrl === "string" && /^http:\/\/127\.0\.0\.1:\d+\/preview\/[a-f0-9]{48}$/.test(status.previewUrl)) {
                content.push({ type: "resource_link", uri: status.previewUrl, name: "VOO Live Preview",
                  mimeType: "text/html", description: "Read-only live view of this source canvas. Open beside the conversation when supported." });
              }
            }
            return send(id, { content });
          } catch (error) {
            const text = error.message === "mcp.noCanvas"
              ? "No VOO canvas is connected. Open https://voo.run/editor/?mcp=1 in your browser (or open the VOO Create desktop app) and retry."
              : error.message || "Tool execution failed";
            return send(id, { isError: true, content: [{ type: "text", text }] });
          }
        }
        default: return send(id, null, { code: -32601, message: "Method not found" });
      }
    } catch (error) { send(id, null, { code: -32603, message: error.message }); }
  }
  lines.on("line", (line) => {
    if (!line.trim()) return;
    let frame;
    try { frame = JSON.parse(line); }
    catch { send(null, null, { code: -32700, message: "Parse error" }); return; }
    void handle(frame);
  });
  return {
    ready: () => localSession?.ready?.() ?? bridge?.ready(),
    async close() {
      lines.close();
      await localSession?.close?.();
      await bridge?.close();
    },
  };
}

export async function startMcpStdioServer({
  embedBridge = process.env.VOO_MCP_EMBED_BRIDGE === "1",
  documentPath, mode,
} = {}) {
  const configuredDocument = documentPath ?? resolveStandaloneDocumentPath();
  const explicitMode = mode ?? process.env.VOO_MCP_MODE;
  const resolvedMode = explicitMode
    ? resolveStandaloneMode({ ...process.env, VOO_MCP_MODE: explicitMode })
    : (configuredDocument ? "standalone" : resolveStandaloneMode());
  const standalone = resolvedMode === "standalone" || (Boolean(configuredDocument) && resolvedMode !== "connected");
  let embedded = null;
  let localSession = null;
  if (standalone) {
    // Standalone owns a document or a workspace directory. It never starts
    // the embedded bridge, opens a browser canvas, or reads a bridge token.
    localSession = createStandaloneDocumentSession({
      documentPath: configuredDocument,
      workspacePath: configuredDocument ? undefined : process.cwd(),
    });
  } else if (embedBridge) {
    try {
      const { startEmbeddedMcpBridge } = await import("./embedded_bridge.js");
      embedded = await startEmbeddedMcpBridge();
    } catch {
      // Fall back to connecting to an external bridge (desktop app / npm run bridge).
    }
  }
  const server = localSession
    ? createMcpStdioServer({ input: process.stdin, output: process.stdout, localSession, autoOpenCanvas: false })
    : createMcpStdioServer({ input: process.stdin, output: process.stdout });
  const closeAll = async () => {
    await server.close();
    if (embedded) {
      const b = embedded;
      embedded = null;
      await b.close().catch(() => {});
    }
  };
  process.stdin.once("end", () => { void closeAll(); });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => { void closeAll().then(() => process.exit(0)); });
  }
  return { ...server, close: closeAll };
}

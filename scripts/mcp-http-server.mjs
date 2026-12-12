#!/usr/bin/env node
/**
 * Remote MCP gateway for VOO Design.
 *
 * Exposes the same MCP tools/resources as scripts/mcp-server.mjs over
 * Streamable HTTP so remote MCP clients (for example provider connectors)
 * can reach the local VOO canvas bridge. Requests are answered as JSON;
 * server-initiated SSE streams are not needed by the canvas tools.
 *
 * The gateway binds to loopback by default. Remote providers need the user
 * to forward it (for example through a tunnel) and to configure the printed
 * URL and token in the provider's MCP/connector settings.
 */

import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { PassThrough } from "node:stream";
import { pathToFileURL } from "node:url";
import { createMcpStdioServer } from "../electron/mcp_server/stdio_server.js";
import { isReadOnlyTool } from "../electron/mcp_server/tool_catalog.js";

export const MCP_HTTP_PATH = "/mcp";
const DEFAULT_TIMEOUT_MS = 150_000;

export function createMcpHttpServer({
  token, getToken, callTool, listTools, path = MCP_HTTP_PATH, timeoutMs = DEFAULT_TIMEOUT_MS,
  getScope = () => "read",
  onToolCall = null,
} = {}) {
  const input = new PassThrough();
  const output = new PassThrough();
  const protocol = createMcpStdioServer({ input, output, callTool, listTools, autoOpenCanvas: false });
  const pending = new Map();
  let buffer = "";

  output.on("data", (chunk) => {
    buffer += chunk.toString();
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      let frame;
      try { frame = JSON.parse(line); } catch { continue; }
      const key = frame?.id === undefined || frame?.id === null ? null : String(frame.id);
      const entry = key === null ? null : pending.get(key);
      if (!entry) continue;
      pending.delete(key);
      clearTimeout(entry.timer);
      entry.resolve(frame);
    }
  });

  function request(frame) {
    if (!frame || typeof frame !== "object" || frame.id === undefined) {
      input.write(`${JSON.stringify(frame)}\n`);
      return Promise.resolve(null);
    }
    const key = String(frame.id);
    if (pending.has(key)) return Promise.reject(new Error(`duplicate request id: ${key}`));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(key);
        reject(new Error("MCP request timeout"));
      }, timeoutMs);
      pending.set(key, { resolve, reject, timer });
      input.write(`${JSON.stringify(frame)}\n`);
    });
  }

  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, content-type, mcp-session-id, x-voo-mcp-token",
    "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
    "Access-Control-Expose-Headers": "Mcp-Session-Id",
  };
  const json = (status, body, extra = {}) => ({
    status,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8", ...extra },
    body: body === null ? "" : JSON.stringify(body),
  });

  const scopeDenied = (frame) => {
    if (frame?.method !== "tools/call" || getScope() === "write") return null;
    const name = frame?.params?.name;
    if (typeof name !== "string" || isReadOnlyTool(name)) return null;
    return {
      jsonrpc: "2.0",
      id: frame.id ?? null,
      result: {
        content: [{ type: "text", text: `MCP scope is read-only: "${name}" is a write tool. Enable write access in VOO Settings -> MCP.` }],
        isError: true,
      },
    };
  };

  async function handleRequest(req) {
    const url = new URL(req.url || "/", "http://localhost");
    if (url.pathname !== path) return json(404, { error: "not_found" });
    if (req.method === "OPTIONS") return { status: 204, headers: cors, body: "" };
    const provided = (req.headers.authorization || "").replace(/^Bearer\s+/i, "") ||
      req.headers["x-voo-mcp-token"] || url.searchParams.get("token") || "";
    // Checked once per request: rotating the token must not revoke a call that
    // was already authenticated and is still running.
    const expectedToken = getToken ? getToken() : token;
    if (!expectedToken || provided !== expectedToken) return json(401, { error: "unauthorized" });
    if (req.method === "GET") return json(405, { error: "sse_not_supported" });
    if (req.method === "DELETE") return { status: 200, headers: cors, body: "" };
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

    let body = "";
    for await (const chunk of req) body += chunk;
    let payload;
    try {
      payload = JSON.parse(body);
    } catch {
      return json(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    }
    const frames = Array.isArray(payload) ? payload : [payload];
    const replies = [];
    for (const frame of frames) {
      if (frame?.method !== "tools/call") {
        const reply = await request(frame);
        if (reply) replies.push(reply);
        continue;
      }
      const startedAt = Date.now();
      const tool = typeof frame.params?.name === "string" ? frame.params.name : "unknown";
      const scope = getScope();
      const denied = scopeDenied(frame);
      let reply = denied;
      if (denied) {
        replies.push(denied);
      } else {
        reply = await request(frame);
        if (reply) replies.push(reply);
      }
      const text = reply?.result?.content?.find?.((item) => item.type === "text")?.text ?? "";
      try {
        onToolCall?.({
          tool,
          scope,
          ok: !reply?.result?.isError,
          durationMs: Date.now() - startedAt,
          errorCode: reply?.result?.isError ? (/read-only/i.test(text) ? "readOnly" : "toolError") : null,
        });
      } catch {}
    }
    if (!replies.length) return { status: 202, headers: cors, body: "" };
    return json(200, Array.isArray(payload) ? replies : replies[0], { "Mcp-Session-Id": "voo" });
  }

  const server = http.createServer((req, res) => {
    handleRequest(req).then(
      ({ status, headers, body }) => {
        res.writeHead(status, headers);
        res.end(body);
      },
      (error) => {
        res.writeHead(500, { ...cors, "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message: error?.message || "Internal error" } }));
      },
    );
  });

  return {
    server,
    protocol,
    request,
    async close() {
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error("MCP gateway closed"));
      }
      pending.clear();
      await protocol.close();
    },
  };
}

export async function startMcpHttpServer({
  port = Number(process.env.VOO_MCP_HTTP_PORT || 8787),
  host = process.env.VOO_MCP_HTTP_HOST || "127.0.0.1",
  token = process.env.VOO_MCP_HTTP_TOKEN,
  getToken,
  getScope = () => (process.env.VOO_MCP_HTTP_SCOPE === "write" ? "write" : "read"),
  callTool,
  listTools,
  onToolCall,
} = {}) {
  const effectiveToken = token || randomBytes(24).toString("hex");
  const gateway = createMcpHttpServer({ token: effectiveToken, getToken, getScope, callTool, listTools, onToolCall });
  await new Promise((resolve, reject) => {
    gateway.server.once("error", reject);
    gateway.server.listen(port, host, resolve);
  });
  const address = gateway.server.address();
  return {
    ...gateway,
    token: effectiveToken,
    url: `http://${host}:${address.port}${MCP_HTTP_PATH}`,
    async close() {
      await new Promise((resolve) => gateway.server.close(resolve));
      await gateway.close();
    },
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  let token = process.env.VOO_MCP_HTTP_TOKEN;
  if (!token) {
    token = randomBytes(24).toString("hex");
    const configDir = process.env.XDG_CONFIG_HOME
      ? path.join(process.env.XDG_CONFIG_HOME, "voo-design")
      : path.join(os.homedir(), ".config", "voo-design");
    fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
    const tokenFile = path.join(configDir, "mcp-http-token");
    fs.writeFileSync(tokenFile, `${token}\n`, { mode: 0o600 });
    console.log(`Bearer token written to ${tokenFile}`);
  }
  const started = await startMcpHttpServer({ token });
  console.log(`VOO MCP HTTP gateway listening at ${started.url}`);
  console.log("Keep this process running while the MCP client is connected.");
  const shutdown = () => { void started.close().then(() => process.exit(0)); };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

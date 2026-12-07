/**
 * Lightweight embedded loopback bridge for standalone `voo-create` MCP usage
 * (no desktop app required). Listens on 127.0.0.1:4179 so the web companion
 * canvas at https://voo.run/editor/?mcp=1 can connect directly.
 */

import http from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { WebSocketServer } from "ws";
import {
  CLI_BRIDGE_DEFAULT_PORT,
  CLI_BRIDGE_PROTOCOL_VERSION,
  CLI_BRIDGE_SERVICE_ID,
} from "../../src/shared/cli_bridge_protocol.js";
import { writeBridgeToken } from "../../src/shared/cli_bridge_token.js";
import { createWsIpcAdapter } from "../ws_ipc_adapter.js";
import { registerMcpRelayChannels } from "./canvas_relay.js";
import { handlePreviewRequest } from "./preview-http.js";

const ALLOWED_ORIGINS = new Set([
  "null",
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  "http://localhost:4176",
  "http://127.0.0.1:4176",
  "http://localhost:4179",
  "http://127.0.0.1:4179",
  "https://voo.run",
  "https://la.voo.run",
]);

function hasValidToken(candidate, expected) {
  if (typeof candidate !== "string" || typeof expected !== "string") return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Attempts to bind the local MCP relay bridge on 127.0.0.1:<port>.
 * Returns `null` if another bridge (e.g. VOO desktop app) already owns the port.
 */
export async function startEmbeddedMcpBridge({
  port = Number(process.env.VOO_CLI_BRIDGE_PORT || CLI_BRIDGE_DEFAULT_PORT),
  host = "127.0.0.1",
} = {}) {
  const activeToken = process.env.VOO_CLI_BRIDGE_TOKEN || randomBytes(32).toString("hex");
  const adapter = createWsIpcAdapter();
  const relay = registerMcpRelayChannels(adapter.ipcMain, {
    getPreviewBaseUrl: () => `http://127.0.0.1:${server.address().port}`,
  });

  const server = http.createServer(async (request, response) => {
    const addr = server.address();
    const expectedHost = `127.0.0.1:${addr.port}`;
    if (request.headers.host !== expectedHost && request.headers.host !== `localhost:${addr.port}`) {
      response.writeHead(403);
      response.end();
      return;
    }
    if (await handlePreviewRequest(request, response, relay)) return;
    if (request.url === "/health") {
      response.writeHead(200, {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      });
      response.end(JSON.stringify({
        ok: true,
        version: CLI_BRIDGE_PROTOCOL_VERSION,
        service: CLI_BRIDGE_SERVICE_ID,
        embedded: true,
      }));
      return;
    }
    response.writeHead(404, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ ok: false, error: "Not Found" }));
  });

  const wss = new WebSocketServer({
    server,
    verifyClient: ({ origin, req }) => {
      if (origin !== undefined) return typeof origin === "string" && ALLOWED_ORIGINS.has(origin);
      return hasValidToken(req.headers["x-voo-cli-bridge-token"], activeToken);
    },
  });
  wss.on("error", () => {});
  wss.on("connection", (socket) => adapter.attach(socket));

  try {
    await new Promise((resolve, reject) => {
      let settled = false;
      const onError = (err) => {
        if (settled) return;
        settled = true;
        server.removeListener("error", onError);
        try { wss.close(); } catch {}
        try { server.close(); } catch {}
        reject(err);
      };
      server.once("error", onError);
      server.listen(port, host, () => {
        if (settled) return;
        settled = true;
        server.removeListener("error", onError);
        resolve();
      });
    });
  } catch (err) {
    if (err?.code === "EADDRINUSE") {
      await relay?.dispose?.();
      return null;
    }
    throw err;
  }

  process.env.VOO_CLI_BRIDGE_TOKEN = activeToken;
  try {
    if (port !== 0) writeBridgeToken(activeToken);
  } catch {
    // Non-fatal: in-process MCP client already has VOO_CLI_BRIDGE_TOKEN in env.
  }

  return {
    port: server.address().port,
    token: activeToken,
    async close() {
      for (const client of wss.clients) {
        try { client.terminate(); } catch {}
      }
      try {
        await new Promise((resolve) => wss.close(resolve));
        await new Promise((resolve) => server.close(resolve));
      } finally {
        await relay?.dispose?.();
      }
    },
  };
}

#!/usr/bin/env node
/**
 * Tauri control sidecar for the in-app MCP HTTP gateway.
 *
 * The Tauri shell spawns this process and relays JSON lines:
 *   request:  {"id": 1, "op": "setScope", "arg": "write"}
 *   response: {"id": 1, "ok": true, "value": {...}}
 *
 * All lifecycle, persistence, token, scope and audit behavior stays in the
 * shared JavaScript manager; Rust only owns the child process.
 */

import fs from "node:fs";
import readline from "node:readline";
import { createMcpGatewayManager } from "../electron/mcp_gateway_manager.js";

const stateFile = process.argv[2];
if (!stateFile) {
  console.error("usage: tauri-mcp-gateway.mjs <state-file>");
  process.exit(2);
}
const envPort = Number(process.env.VOO_MCP_HTTP_PORT);
process.stderr.write(`[gateway-sidecar] state=${stateFile} exists=${fs.existsSync(stateFile)} envPort=${Number.isInteger(envPort) ? envPort : ""}\n`);

const manager = createMcpGatewayManager({ stateFile });
if (Number.isInteger(envPort) && envPort > 0) await manager.setPort(envPort);
process.stderr.write(`[gateway-sidecar] resolvedPort=${manager.status().port} tokenMasked=${manager.status().tokenMasked}\n`);
void manager.init();
let closed = false;

async function shutdown() {
  if (closed) return;
  closed = true;
  await manager.dispose().catch(() => {});
  process.exit(0);
}

function reply(id, ok, value, error) {
  process.stdout.write(`${JSON.stringify(ok ? { id, ok, value } : { id, ok, error })}\n`);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", async (line) => {
  if (!line.trim()) return;
  let request;
  try { request = JSON.parse(line); } catch { return; }
  const { id, op, arg } = request ?? {};
  try {
    let value;
    switch (op) {
      case "status": value = manager.status(); break;
      case "setEnabled": value = await manager.setEnabled(Boolean(arg)); break;
      case "setPort": value = await manager.setPort(arg); break;
      case "setScope": value = await manager.setScope(arg); break;
      case "rotateToken": value = await manager.rotateToken(); break;
      case "clearAudit": value = await manager.clearAudit(); break;
      case "exportAudit": value = manager.exportAudit(); break;
      case "checkCanvas": value = await manager.checkCanvas(); break;
      default: throw new Error(`unknown MCP gateway operation: ${op}`);
    }
    reply(id, true, value);
  } catch (error) {
    reply(id, false, null, error?.message || String(error));
  }
});
rl.on("close", () => { void shutdown(); });
process.once("SIGTERM", () => { void shutdown(); });
process.once("SIGINT", () => { void shutdown(); });

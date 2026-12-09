/**
 * Headless end-to-end acceptance for the in-app MCP HTTP gateway.
 *
 * Starts the loopback CLI bridge, serves the editor with Vite, opens it in
 * headless Chromium (Playwright), starts the gateway manager and runs the
 * real MCP acceptance client against the live canvas.
 *
 * Run: node tests/e2e/mcp_gateway.e2e.mjs
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { createMcpGatewayManager } from "../../electron/mcp_gateway_manager.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "voo-mcp-e2e-"));
const configDir = path.join(tmp, "config");

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForHttp(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function spawnLogged(command, args, env) {
  const child = spawn(command, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (chunk) => process.stderr.write(chunk));
  child.stderr.on("data", (chunk) => process.stderr.write(chunk));
  return child;
}

async function waitForCanvas(manager, { stable = 3, timeoutMs = 60_000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let streak = 0;
  let status;
  while (Date.now() < deadline) {
    status = await manager.checkCanvas();
    streak = status.canvasConnected ? streak + 1 : 0;
    if (streak >= stable) return status;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Canvas did not stay connected (streak ${streak})`);
}

async function probeCanvas(url, token, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = "no attempt";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: "warmup", method: "tools/call", params: { name: "inspect_layer_tree", arguments: { depth: 1 } } }),
      });
      const body = await response.json();
      const text = body?.result?.content?.[0]?.text ?? "";
      if (!body?.result?.isError && !/disconnected|No VOO canvas/i.test(text)) return;
      lastError = text;
    } catch (error) {
      lastError = error?.message || String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Canvas did not answer a read probe: ${lastError}`);
}

async function runAcceptance(url, token) {
  const child = spawn(process.execPath, [path.join(ROOT, "tests/e2e/helpers/mcp_http_client.mjs"), url, token], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  const code = await new Promise((resolve) => child.on("exit", resolve));
  return { code, output };
}

const bridgePort = await freePort();
const gatewayPort = await freePort();
const vitePort = await freePort();
fs.mkdirSync(configDir, { recursive: true });
process.env.XDG_CONFIG_HOME = configDir;
process.env.VOO_CLI_BRIDGE_PORT = String(bridgePort);

let browser;
let vite;
let bridge;
let manager;
let failed = true;
try {
  bridge = spawnLogged(process.execPath, ["scripts/cli-bridge.mjs"], {
    XDG_CONFIG_HOME: configDir,
    VOO_CLI_BRIDGE_PORT: String(bridgePort),
    VOO_CLI_BRIDGE_ORIGINS: `http://127.0.0.1:${vitePort},http://localhost:${vitePort}`,
  });
  vite = spawnLogged("npx", ["vite", "--port", String(vitePort), "--strictPort", "--host", "127.0.0.1"], {
    VITE_CLI_BRIDGE_URL: `ws://127.0.0.1:${bridgePort}`,
  });
  await waitForHttp(`http://127.0.0.1:${vitePort}/`);

  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  // Warm Vite's dependency optimization once, then reload so the acceptance
  // runs against a page that will not be reloaded mid-flight.
  let lastNavigation = Date.now();
  page.on("framenavigated", () => { lastNavigation = Date.now(); });
  await page.goto(`http://127.0.0.1:${vitePort}/?mcp=1&harness=1`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await page.reload({ waitUntil: "networkidle" });
  while (Date.now() - lastNavigation < 3000) await page.waitForTimeout(250);

  manager = createMcpGatewayManager({ stateFile: path.join(tmp, "mcp-gateway.json") });
  await manager.setPort(gatewayPort);
  let status = await manager.setEnabled(true);
  if (!status.running) throw new Error(`Gateway did not start: ${JSON.stringify(status.recentErrors)}`);

  status = await waitForCanvas(manager);
  await probeCanvas(status.url, status.token);
  const run = await runAcceptance(status.url, status.token);
  process.stdout.write(run.output);
  // No retry: the first round must pass on its own.
  if (run.code !== 0) throw new Error(`MCP acceptance failed with exit ${run.code}`);
  failed = false;
  console.log("MCP gateway headless e2e passed");
} finally {
  await manager?.dispose().catch(() => {});
  await browser?.close().catch(() => {});
  vite?.kill("SIGTERM");
  bridge?.kill("SIGTERM");
  fs.rmSync(tmp, { recursive: true, force: true });
  if (failed) process.exitCode = 1;
}

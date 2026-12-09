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

async function callTool(url, token, name, args = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: `scope-${name}`, method: "tools/call", params: { name, arguments: args } }),
  });
  const body = await response.json();
  return body?.result;
}

function resultText(result) {
  return result?.content?.find?.((item) => item.type === "text")?.text ?? "";
}

async function listTools(url, token) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: "matrix-list", method: "tools/list" }),
  });
  const body = await response.json();
  return body?.result?.tools ?? [];
}

async function runScopeMatrix(url, token) {
  const tools = await listTools(url, token);
  const failures = [];
  for (const tool of tools) {
    const result = await callTool(url, token, tool.name, {});
    const text = resultText(result);
    if (tool.annotations?.readOnlyHint === false) {
      if (!result?.isError || !/read-only/i.test(text)) failures.push({ name: tool.name, expected: "read-only", got: text.slice(0, 120) });
    } else if (/read-only/i.test(text)) {
      failures.push({ name: tool.name, expected: "allowed", got: text.slice(0, 120) });
    }
  }
  const summary = {
    total: tools.length,
    read: tools.filter((tool) => tool.annotations?.readOnlyHint !== false).length,
    write: tools.filter((tool) => tool.annotations?.readOnlyHint === false).length,
    failures,
  };
  console.log(JSON.stringify({ scopeMatrix: summary }));
  if (failures.length) throw new Error(`Scope matrix failures: ${JSON.stringify(failures.slice(0, 5))}`);
}

async function readTree(url, token, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = "no attempt";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: "warmup", method: "tools/call", params: { name: "inspect_layer_tree", arguments: { depth: 2 } } }),
      });
      const body = await response.json();
      const text = body?.result?.content?.[0]?.text ?? "";
      if (!body?.result?.isError && !/disconnected|No VOO canvas/i.test(text)) return JSON.parse(text || "{}");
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
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  // Warm Vite's dependency optimization once, then reload so the acceptance
  // runs against a page that will not be reloaded mid-flight.
  let lastNavigation = Date.now();
  page.on("framenavigated", () => { lastNavigation = Date.now(); });
  await page.goto(`http://127.0.0.1:${vitePort}/?mcp=1&harness=1`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await page.reload({ waitUntil: "networkidle" });
  while (Date.now() - lastNavigation < 3000) await page.waitForTimeout(250);

  const stateFile = path.join(tmp, "mcp-gateway.json");
  manager = createMcpGatewayManager({ stateFile });
  await manager.setPort(gatewayPort);
  let status = await manager.setEnabled(true);
  if (!status.running) throw new Error(`Gateway did not start: ${JSON.stringify(status.recentErrors)}`);

  status = await waitForCanvas(manager);
  if (status.scope !== "read") throw new Error(`Expected read-only default, got ${status.scope}`);
  const baseline = await readTree(status.url, status.token);
  await runScopeMatrix(status.url, status.token);
  for (const [name, args] of [["create_shape", { kind: "rect", x: 10, y: 10, width: 20, height: 20 }], ["undo", {}]]) {
    const denied = await callTool(status.url, status.token, name, args);
    if (!denied?.isError || !/read-only/i.test(resultText(denied))) {
      throw new Error(`${name} was not rejected in read-only scope: ${resultText(denied)}`);
    }
  }
  const unchanged = await readTree(status.url, status.token);
  if (unchanged.totalCount !== baseline.totalCount) throw new Error("A denied write changed the canvas");

  await manager.setScope("write");
  status = await waitForCanvas(manager);
  await readTree(status.url, status.token);
  const run = await runAcceptance(status.url, status.token);
  process.stdout.write(run.output);
  // No retry: the first round must pass on its own.
  if (run.code !== 0) throw new Error(`MCP acceptance failed with exit ${run.code}`);

  const acceptedToken = status.token;
  status = await manager.rotateToken();
  if (status.token === acceptedToken) throw new Error("Token did not rotate");
  if (status.scope !== "write") throw new Error("Token rotation changed the scope");
  const pingStatus = async (token) => (await fetch(status.url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: "ping", method: "ping" }),
  })).status;
  if (await pingStatus(acceptedToken) !== 401) throw new Error("Old token still accepted after rotation");
  if (await pingStatus(status.token) !== 200) throw new Error("New token rejected without a gateway restart");

  // Real Settings UI: the browser build has no preload, so expose the same API
  // surface backed by the running manager.
  await page.exposeFunction("__vooMcpGateway", async (operation, value) => {
    switch (operation) {
      case "status": return manager.status();
      case "setEnabled": return manager.setEnabled(value);
      case "setPort": return manager.setPort(value);
      case "setScope": return manager.setScope(value);
      case "rotateToken": return manager.rotateToken();
      case "clearAudit": return manager.clearAudit();
      case "exportAudit": return manager.exportAudit();
      case "checkCanvas": return manager.checkCanvas();
      default: throw new Error(`Unknown MCP gateway operation: ${operation}`);
    }
  });
  await page.evaluate(() => {
    window.vooDesktop = {
      ...(window.vooDesktop || {}),
      mcpGateway: {
        status: () => window.__vooMcpGateway("status"),
        setEnabled: (enabled) => window.__vooMcpGateway("setEnabled", enabled),
        setPort: (port) => window.__vooMcpGateway("setPort", port),
        setScope: (scope) => window.__vooMcpGateway("setScope", scope),
        rotateToken: () => window.__vooMcpGateway("rotateToken"),
        clearAudit: () => window.__vooMcpGateway("clearAudit"),
        exportAudit: () => window.__vooMcpGateway("exportAudit"),
        checkCanvas: () => window.__vooMcpGateway("checkCanvas"),
      },
    };
  });
  await page.bringToFront();
  await page.getByRole("button", { name: /Settings|设置/ }).first().click();
  await page.getByText(/MCP/).first().click();
  const gatewaySection = page.locator("[data-testid='mcp-gateway-settings']");
  await gatewaySection.waitFor({ state: "visible", timeout: 15_000 });
  if (!(await gatewaySection.getByText(/old token stops working|旧令牌立即失效/).isVisible())) {
    throw new Error("Missing token rotation hint in Settings");
  }
  const tokenCode = gatewaySection.locator("code").nth(1);
  if (!(await tokenCode.innerText()).includes("…")) throw new Error("Token is not masked by default");
  await gatewaySection.getByText(/^(Show|显示)$/).click();
  const revealedToken = await tokenCode.innerText();
  if (revealedToken.includes("…")) throw new Error("Show did not reveal the token");
  await gatewaySection.getByText(/^(Copy|复制)$/).nth(1).click();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText().catch(() => ""));
  if (clipboard !== revealedToken && !(await gatewaySection.getByText(/Copied|已复制/).isVisible().catch(() => false))) {
    throw new Error(`Copy did not copy the token (clipboard starts with ${clipboard.slice(0, 6)})`);
  }
  await gatewaySection.getByText(/^(Hide|隐藏)$/).click();
  if (!(await tokenCode.innerText()).includes("…")) throw new Error("Hide did not mask the token");
  const beforeUiRotation = manager.status();
  await gatewaySection.getByText(/^(Regenerate|重新生成)$/).click();
  let afterUiRotation = manager.status();
  for (let attempt = 0; attempt < 100 && afterUiRotation.token === beforeUiRotation.token; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    afterUiRotation = manager.status();
  }
  if (afterUiRotation.token === beforeUiRotation.token) throw new Error("Settings Regenerate did not change the token");
  if (afterUiRotation.scope !== "write") throw new Error("Settings rotation changed the scope");
  if (!afterUiRotation.running || afterUiRotation.startedAt !== beforeUiRotation.startedAt) throw new Error("Settings rotation restarted the gateway");
  if (await pingStatus(beforeUiRotation.token) !== 401) throw new Error("Old token still accepted after Settings rotation");
  if (await pingStatus(afterUiRotation.token) !== 200) throw new Error("New token rejected after Settings rotation");
  const reloaded = createMcpGatewayManager({ stateFile });
  if (reloaded.status().token !== afterUiRotation.token || reloaded.status().scope !== "write") throw new Error("Rotation was not persisted");

  const audit = gatewaySection.getByTestId("mcp-gateway-audit");
  if (!(await audit.getByText("inspect_layer_tree").count())) throw new Error("Audit did not record tool calls");
  if ((await audit.innerText()).match(/[a-f0-9]{48}/)) throw new Error("Audit leaked a full token");
  if (!(await audit.getByText(/arguments|document text|参数|文稿内容/).isVisible())) throw new Error("Missing export privacy hint");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    audit.getByText(/^(Export audit|导出审计)$/).click(),
  ]);
  const exported = JSON.parse(fs.readFileSync(await download.path(), "utf8"));
  if (!Array.isArray(exported.entries) || !exported.entries.length) throw new Error("Exported audit has no entries");
  if (/[a-f0-9]{48}/.test(JSON.stringify(exported))) throw new Error("Exported audit leaked a full token");
  for (const entry of exported.entries) {
    const keys = Object.keys(entry).sort().join(",");
    if (keys !== "at,durationMs,errorCode,ok,scope,tool") throw new Error(`Unexpected audit fields: ${keys}`);
  }
  await audit.getByText(/^(Clear|清空)$/).click();
  await page.waitForFunction(() => !document.querySelector("[data-testid='mcp-gateway-audit']")?.innerText.includes("inspect_layer_tree"));

  status = afterUiRotation;
  await manager.setScope("read");
  const deniedAfter = await callTool(status.url, status.token, "create_shape", { kind: "rect", x: 1, y: 1, width: 5, height: 5 });
  if (!deniedAfter?.isError || !/read-only/i.test(resultText(deniedAfter))) {
    throw new Error(`Write tool was not rejected after switching back to read-only: ${resultText(deniedAfter)}`);
  }
  const finalTree = await readTree(status.url, status.token);
  if (finalTree.totalCount !== baseline.totalCount) throw new Error("Read-only mode left a changed canvas");

  await manager.setScope("write");
  const nanoSample = {
    version: 1, kind: "nano-banana-layers",
    layers: [
      { id: "nano-title", name: "Nano Title", type: "text", x: 20, y: 20, width: 220, height: 40, text: "Nano Title", style: { fill: "#ffffff", fontSize: 24, fontWeight: "700" } },
      { id: "nano-card", name: "Nano Card", type: "shape", kind: "rect", x: 0, y: 0, width: 300, height: 160, fill: "#101014" },
      { id: "nano-dot", name: "Nano Dot", type: "image", assetId: "asset-1", x: 10, y: 10, width: 32, height: 32 },
    ],
    assets: { "asset-1": { id: "asset-1", mime: "image/png", dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" } },
  };
  await page.evaluate(async (sample) => {
    const mod = await import("/src/canvas/components/browser_drawer/nano_banana_import.js");
    await mod.importNanoBananaDesign({ parsed: sample, engine: window.__vooEditor, canCommit: () => true });
  }, nanoSample);
  const flattenNano = (tree) => {
    const found = [];
    const walk = (node) => {
      if (!node || typeof node !== "object") return;
      if (node.id) found.push(node);
      for (const child of node.children ?? []) walk(child);
    };
    for (const layer of tree.layers ?? []) walk(layer);
    return found;
  };
  const readNanoRaw = async () => {
    const reply = await callTool(status.url, status.token, "inspect_layer_tree", { depth: 8 });
    if (reply?.isError) throw new Error(`MCP inspect failed: ${resultText(reply)}`);
    const rawText = resultText(reply) || "{}";
    const flat = flattenNano(JSON.parse(rawText));
    if (!flat.some((node) => node.kind === "text")) {
      fs.writeFileSync("/private/tmp/nano-inspect-raw.json", rawText);
      fs.writeFileSync("/private/tmp/nano-doc-nodes.json", JSON.stringify(await page.evaluate(() => Object.values(window.__vooEditor.getDocument()?.nodes || {})), null, 2));
    }
    return flat;
  };
  const nanoText = await page.evaluate(() => {
    const node = Object.values(window.__vooEditor.getDocument()?.nodes || {}).find((item) => item.kind === "text");
    return node ? { id: node.id, text: node.text } : null;
  });
  if (!nanoText) throw new Error("Document has no Nano Banana text node");
  const readNanoText = async () => {
    const reply = await callTool(status.url, status.token, "inspect_layer_tree", { layerId: nanoText.id, depth: 1 });
    if (reply?.isError) throw new Error(`MCP inspect failed: ${resultText(reply)}`);
    return JSON.parse(resultText(reply) || "{}")?.root?.textContent;
  };
  const originalNanoText = await readNanoText();
  await callTool(status.url, status.token, "mutate_layer_text", { layerId: nanoText.id, patch: { text: "Nano Changed" } });
  const changedNanoText = await readNanoText();
  if (changedNanoText !== "Nano Changed") throw new Error(`MCP text mutation failed: ${JSON.stringify(changedNanoText)}`);
  await callTool(status.url, status.token, "undo", {});
  const undoneNanoText = await readNanoText();
  if (undoneNanoText !== originalNanoText) throw new Error(`One undo did not restore the import: ${JSON.stringify(undoneNanoText)}`);
  const nanoExport = await callTool(status.url, status.token, "export_layers", { layerIds: [nanoText.id] });
  if (nanoExport?.isError) throw new Error(`Nano Banana export failed: ${resultText(nanoExport)}`);
  console.log(JSON.stringify({ nanoMcp: { original: originalNanoText, modified: changedNanoText, undone: undoneNanoText, exported: true } }));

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

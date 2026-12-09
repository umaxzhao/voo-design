/**
 * Standalone protocol check for agent-storyboard-acceptance.mjs.
 * Uses a fake OpenAI-compatible model and a fake MCP HTTP server; it is NOT
 * real-model evidence.
 *
 * Run: node protocol-check.mjs
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const acceptanceScript = path.join(packageRoot, "agent-storyboard-acceptance.mjs");

function serve(handler) {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = raw ? JSON.parse(raw) : null;
      const reply = await handler(body, req);
      if (reply?.delayMs) await new Promise((done) => setTimeout(done, reply.delayMs));
      res.writeHead(reply?.status ?? 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(reply?.body ?? {}));
    });
    server.listen(0, "127.0.0.1", () =>
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(done)),
      }),
    );
  });
}

const TOOLS = [
  { name: "storyboard_edit", description: "Edit the storyboard", inputSchema: { type: "object", properties: { op: { type: "string" } } }, annotations: { readOnlyHint: false } },
  { name: "clip_edit", description: "Alias", inputSchema: { type: "object", properties: { op: { type: "string" } } }, annotations: { readOnlyHint: false } },
  { name: "voo_status", description: "Status", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
];

function mcpServer(secret) {
  let trims = 0;
  return serve((frame) => {
    if (frame.method === "initialize") {
      return { body: { jsonrpc: "2.0", id: frame.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "fake", version: "1" } } } };
    }
    if (frame.method === "tools/list") {
      return { body: { jsonrpc: "2.0", id: frame.id, result: { tools: TOOLS } } };
    }
    const args = frame.params?.arguments ?? {};
    if (frame.params?.name === "storyboard_edit" && args.op === "trim") {
      trims += 1;
      if (trims === 1) {
        return { body: { jsonrpc: "2.0", id: frame.id, result: { isError: true, content: [{ type: "text", text: `TRANSIENT token ${secret} Authorization: Bearer abc123` }] } } };
      }
    }
    const value = args.op === "export"
      ? { exported: true, movie: { srt: "1\n00:00:00,000 --> 00:00:01,000\n中文字幕\n", mp4Base64: Buffer.from("fake-mp4").toString("base64"), duration: 1, frames: 10, partial: false } }
      : { shots: [{ id: "shot-1", outPoint: 0.4 }], srt: "1\n..." };
    return { body: { jsonrpc: "2.0", id: frame.id, result: { content: [{ type: "text", text: JSON.stringify(value) }] } } };
  });
}

function modelServer({ delayMs = 0 } = {}) {
  let exported = false;
  return serve((body) => {
    if (delayMs) return { delayMs, body: { choices: [{ message: { role: "assistant", content: "late" } }] } };
    const messages = body.messages ?? [];
    const toolMessages = messages.filter((message) => message.role === "tool");
    const lastTool = toolMessages.at(-1)?.content ?? "";
    if (!toolMessages.length || lastTool.includes("TRANSIENT")) {
      return {
        body: {
          choices: [{
            message: {
              role: "assistant",
              content: null,
              tool_calls: [{ id: `call_${toolMessages.length}_trim`, type: "function", function: { name: "storyboard_edit", arguments: JSON.stringify({ op: "trim", index: 1, outPoint: 0.4 }) } }],
            },
          }],
        },
      };
    }
    if (!exported) {
      exported = true;
      return {
        body: {
          choices: [{
            message: {
              role: "assistant",
              content: null,
              tool_calls: [{ id: "call_export", type: "function", function: { name: "storyboard_edit", arguments: JSON.stringify({ op: "export" }) } }],
            },
          }],
        },
      };
    }
    return { body: { choices: [{ message: { role: "assistant", content: "done" } }] } };
  });
}

function runAcceptance(env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [acceptanceScript, "把第二镜头缩短、加叠化和中文字幕并导出"], {
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-protocol-"));
  const servers = [];
  try {
    const mcp = await mcpServer("mcp-secret-token");
    const model = await modelServer();
    servers.push(mcp, model);
    const report = path.join(dir, "report.json");
    const run = await runAcceptance({
      VOO_MCP_HTTP_URL: `${mcp.url}/mcp`,
      VOO_MCP_HTTP_TOKEN: "mcp-secret-token",
      VOO_TEST_MODEL_BASE_URL: `${model.url}/v1`,
      VOO_TEST_MODEL_API_KEY: "model-secret-key",
      VOO_TEST_MODEL: "fake-model",
      VOO_ACCEPT_REPORT: report,
      VOO_ACCEPT_MAX_ROUNDS: "6",
    });
    assert.equal(run.code, 0, run.stderr || run.stdout);
    const parsed = JSON.parse(fs.readFileSync(report, "utf8"));
    assert.equal(parsed.passed, true);
    assert.deepEqual(parsed.modelChose.map((call) => call.args.op), ["trim", "trim", "export"]);
    assert.deepEqual(parsed.callOrder.map((call) => call.args.op), ["trim", "trim", "export"]);
    assert.equal(parsed.artifacts.mp4, true);
    assert.ok(parsed.artifacts.srt.includes("中文字幕"));
    assert.ok(parsed.transcript.some((entry) => entry.type === "tool_result" && entry.isError));
    const raw = fs.readFileSync(report, "utf8");
    assert.ok(!raw.includes("mcp-secret-token"));
    assert.ok(!raw.includes("model-secret-key"));
    assert.ok(!raw.includes("Bearer abc123"));
    assert.ok(raw.includes("[redacted]"));

    const slow = await modelServer({ delayMs: 400 });
    servers.push(slow);
    const timeoutReport = path.join(dir, "timeout.json");
    const timeoutRun = await runAcceptance({
      VOO_MCP_HTTP_URL: `${mcp.url}/mcp`,
      VOO_MCP_HTTP_TOKEN: "token",
      VOO_TEST_MODEL_BASE_URL: `${slow.url}/v1`,
      VOO_TEST_MODEL_API_KEY: "key",
      VOO_TEST_MODEL: "slow-model",
      VOO_ACCEPT_REPORT: timeoutReport,
      VOO_ACCEPT_REQUEST_TIMEOUT_MS: "60",
    });
    assert.equal(timeoutRun.code, 1);
    const timeout = JSON.parse(fs.readFileSync(timeoutReport, "utf8"));
    assert.equal(timeout.passed, false);
    assert.match(timeout.reason, /timed out|abort/i);
    console.log("PASS standalone protocol check: tool_calls, error feedback, timeout, report and redaction");
  } finally {
    for (const server of servers) await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

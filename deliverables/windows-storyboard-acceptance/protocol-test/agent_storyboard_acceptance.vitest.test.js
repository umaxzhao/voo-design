import { afterEach, describe, expect, it } from "vitest";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const closers = [];
const dirs = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-accept-"));
  dirs.push(dir);
  return dir;
}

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
    server.listen(0, "127.0.0.1", () => {
      closers.push(() => new Promise((done) => server.close(done)));
      resolve(`http://127.0.0.1:${server.address().port}`);
    });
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
    if (frame.method === "initialize") return { body: { jsonrpc: "2.0", id: frame.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "fake", version: "1" } } } };
    if (frame.method === "tools/list") return { body: { jsonrpc: "2.0", id: frame.id, result: { tools: TOOLS } } };
    const name = frame.params?.name;
    const args = frame.params?.arguments ?? {};
    if (name === "storyboard_edit" && args.op === "trim") {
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
    const child = spawn(process.execPath, ["scripts/agent-storyboard-acceptance.mjs", "把第二镜头缩短、加叠化和中文字幕并导出"], {
      cwd: process.cwd(),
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

describe("real-model acceptance runner", () => {
  it("drives the model's own tool calls, feeds errors back and redacts secrets", async () => {
    const mcp = await mcpServer("mcp-secret-token");
    const model = await modelServer();
    const report = path.join(tempDir(), "report.json");
    const run = await runAcceptance({
      VOO_MCP_HTTP_URL: `${mcp}/mcp`,
      VOO_MCP_HTTP_TOKEN: "mcp-secret-token",
      VOO_TEST_MODEL_BASE_URL: `${model}/v1`,
      VOO_TEST_MODEL_API_KEY: "model-secret-key",
      VOO_TEST_MODEL: "fake-model",
      VOO_ACCEPT_REPORT: report,
      VOO_ACCEPT_MAX_ROUNDS: "6",
    });
    expect(run.code).toBe(0);
    const parsed = JSON.parse(fs.readFileSync(report, "utf8"));
    expect(parsed.passed).toBe(true);
    expect(parsed.modelChose.map((call) => call.args.op)).toEqual(["trim", "trim", "export"]);
    expect(parsed.callOrder.map((call) => call.args.op)).toEqual(["trim", "trim", "export"]);
    expect(parsed.artifacts.mp4).toBe(true);
    expect(parsed.artifacts.srt).toContain("中文字幕");
    expect(fs.readFileSync(parsed.artifacts.mp4Path, "utf8")).toBe("fake-mp4");
    expect(fs.readFileSync(parsed.artifacts.srtPath, "utf8")).toContain("中文字幕");
    expect(parsed.transcript.some((entry) => entry.type === "tool_result" && entry.isError)).toBe(true);
    const raw = fs.readFileSync(report, "utf8");
    expect(raw).not.toContain("mcp-secret-token");
    expect(raw).not.toContain("model-secret-key");
    expect(raw).not.toContain("Bearer abc123");
    expect(raw).toContain("[redacted]");
  }, 20_000);

  it("times out a stalled model and records the failure", async () => {
    const mcp = await mcpServer("token");
    const model = await modelServer({ delayMs: 400 });
    const report = path.join(tempDir(), "timeout.json");
    const run = await runAcceptance({
      VOO_MCP_HTTP_URL: `${mcp}/mcp`,
      VOO_MCP_HTTP_TOKEN: "token",
      VOO_TEST_MODEL_BASE_URL: `${model}/v1`,
      VOO_TEST_MODEL_API_KEY: "key",
      VOO_TEST_MODEL: "slow-model",
      VOO_ACCEPT_REPORT: report,
      VOO_ACCEPT_REQUEST_TIMEOUT_MS: "60",
    });
    expect(run.code).toBe(1);
    const parsed = JSON.parse(fs.readFileSync(report, "utf8"));
    expect(parsed.passed).toBe(false);
    expect(parsed.reason).toMatch(/timed out|abort/i);
  }, 20_000);
});

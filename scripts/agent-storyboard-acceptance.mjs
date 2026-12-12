#!/usr/bin/env node
/**
 * Real-model Storyboard acceptance.
 *
 * Offers the live MCP tool catalog to an OpenAI-compatible test model, lets it
 * choose tools for a natural-language brief, executes those calls through the
 * HTTP MCP gateway, and records the model's own choices. No tool plan is
 * supplied by this script.
 *
 * Required environment:
 *   VOO_MCP_HTTP_URL, VOO_MCP_HTTP_TOKEN
 *   VOO_TEST_MODEL_BASE_URL, VOO_TEST_MODEL, VOO_TEST_MODEL_API_KEY
 * Optional:
 *   VOO_ACCEPT_TOOL_FILTER=storyboard_edit,clip_edit,voo_status
 *   VOO_ACCEPT_MAX_ROUNDS=8
 *   VOO_ACCEPT_REPORT=/path/report.json
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const instruction =
  process.argv.slice(2).join(" ").trim() ||
  "把第二镜头缩短、加叠化和中文字幕并导出";
const MCP_URL = process.env.VOO_MCP_HTTP_URL;
const MCP_TOKEN = process.env.VOO_MCP_HTTP_TOKEN;
const BASE_URL = process.env.VOO_TEST_MODEL_BASE_URL?.replace(/\/+$/, "");
const API_KEY = process.env.VOO_TEST_MODEL_API_KEY;
const MODEL = process.env.VOO_TEST_MODEL;
const MAX_ROUNDS = Number(process.env.VOO_ACCEPT_MAX_ROUNDS) || 8;
const REQUEST_TIMEOUT_MS = Number(process.env.VOO_ACCEPT_REQUEST_TIMEOUT_MS) || 120_000;
const TOTAL_TIMEOUT_MS = Number(process.env.VOO_ACCEPT_TOTAL_TIMEOUT_MS) || 0;
const deadline = TOTAL_TIMEOUT_MS > 0 ? Date.now() + TOTAL_TIMEOUT_MS : Infinity;
const FILTER = (process.env.VOO_ACCEPT_TOOL_FILTER || "")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);

for (const [name, value] of Object.entries({
  VOO_MCP_HTTP_URL: MCP_URL,
  VOO_MCP_HTTP_TOKEN: MCP_TOKEN,
  VOO_TEST_MODEL_BASE_URL: BASE_URL,
  VOO_TEST_MODEL: MODEL,
  VOO_TEST_MODEL_API_KEY: API_KEY,
})) {
  if (!value) {
    console.error(`Missing ${name}`);
    process.exit(2);
  }
}

let mcpId = 0;
const SECRETS = [MCP_TOKEN, API_KEY].filter(Boolean);

/** Keep tokens and keys out of transcripts and reports. */
export function redactSecrets(value) {
  let text = String(value ?? "");
  for (const secret of SECRETS) text = text.split(secret).join("[redacted]");
  return text.replace(/Bearer\s+[^\s"']+/gi, "Bearer [redacted]");
}

async function fetchWithTimeout(url, options = {}) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error("Acceptance run timed out");
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error("Request timed out")),
    Math.max(1, Math.min(REQUEST_TIMEOUT_MS, remaining)),
  );
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function mcp(frame) {
  const response = await fetchWithTimeout(MCP_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${MCP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(frame),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`MCP HTTP ${response.status}: ${redactSecrets(text).slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const transcript = [];
const callOrder = [];
const artifacts = { mp4: false, mp4Path: null, mp4Sha256: null, srt: null, srtPath: null, duration: null, frames: null, partial: false };
const report = {
  model: MODEL,
  instruction: redactSecrets(instruction),
  toolsOffered: [],
  modelChose: [],
  callOrder,
  artifacts,
  passed: false,
  reason: null,
  transcript,
};

try {
  await mcp({
    jsonrpc: "2.0",
    id: ++mcpId,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "voo-agent-acceptance", version: "1" },
    },
  });
  const listed = await mcp({ jsonrpc: "2.0", id: ++mcpId, method: "tools/list", params: {} });
  const allTools = listed.result.tools;
  const tools = allTools.filter((tool) => !FILTER.length || FILTER.includes(tool.name));
  report.toolsOffered = tools.map((tool) => tool.name);

  const messages = [
    {
      role: "system",
      content:
        "You are the VOO design agent. Satisfy the user's brief by calling the available tools. Do not reply with a plan only; make the edits and export when asked.",
    },
    { role: "user", content: instruction },
  ];

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const response = await fetchWithTimeout(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        messages,
        tools: tools.map((tool) => ({
          type: "function",
          function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.inputSchema,
          },
        })),
        tool_choice: "auto",
        temperature: 0,
      }),
    });
    if (!response.ok) throw new Error(`Model HTTP ${response.status}: ${redactSecrets(await response.text()).slice(0, 300)}`);
    const payload = await response.json();
    const message = payload.choices?.[0]?.message;
    if (!message) throw new Error("Model returned no message");
    messages.push(message);
    const calls = message.tool_calls ?? [];
    if (!calls.length) {
      transcript.push({ type: "final", content: redactSecrets(message.content ?? "") });
      break;
    }
    for (const call of calls) {
      const name = call.function?.name;
      let args = {};
      try {
        args = JSON.parse(call.function?.arguments || "{}");
      } catch {
        args = { raw: call.function?.arguments };
      }
      transcript.push({ type: "tool_call", name, args: JSON.parse(redactSecrets(JSON.stringify(args))) });
      callOrder.push({ name, args: JSON.parse(redactSecrets(JSON.stringify(args))) });
      if (name === "storyboard_edit" || name === "clip_edit") report.modelChose.push({ name, args });
      const reply = await mcp({
        jsonrpc: "2.0",
        id: ++mcpId,
        method: "tools/call",
        params: { name, arguments: args },
      });
      const text =
        reply?.result?.content?.find((item) => item.type === "text")?.text ??
        JSON.stringify(reply?.result ?? reply?.error ?? null);
      const isError = Boolean(reply?.result?.isError || reply?.error);
      if (!isError && ["storyboard_edit", "clip_edit"].includes(name) && args.op === "export") {
        let exported = null;
        try { exported = JSON.parse(text); } catch { exported = null; }
        const movie = exported?.movie;
        const reportBase = process.env.VOO_ACCEPT_REPORT
          ? path.resolve(process.env.VOO_ACCEPT_REPORT).replace(/\.json$/i, "")
          : path.join(process.cwd(), `storyboard-acceptance-${Date.now()}`);
        if (movie?.mp4Base64) {
          const bytes = Buffer.from(movie.mp4Base64, "base64");
          artifacts.mp4Path = `${reportBase}.mp4`;
          fs.writeFileSync(artifacts.mp4Path, bytes);
          artifacts.mp4 = true;
          artifacts.mp4Sha256 = createHash("sha256").update(bytes).digest("hex");
          artifacts.duration = movie.duration ?? null;
          artifacts.frames = movie.frames ?? null;
          artifacts.partial = Boolean(movie.partial);
        }
        if (typeof movie?.srt === "string") {
          artifacts.srt = movie.srt;
          artifacts.srtPath = `${reportBase}.srt`;
          fs.writeFileSync(artifacts.srtPath, movie.srt);
        }
      }
      transcript.push({ type: "tool_result", name, isError, text: redactSecrets(String(text)).slice(0, 4000) });
      messages.push({ role: "tool", tool_call_id: call.id, content: String(text) });
    }
  }

  if (!report.modelChose.length) {
    report.reason = "The model never chose storyboard_edit or clip_edit.";
  } else if (!artifacts.mp4) {
    report.reason = "The model edited but never exported a usable MP4 artifact.";
  } else if (artifacts.srt === null) {
    report.reason = "The export returned no SRT text.";
  } else if (artifacts.partial) {
    report.reason = "The export was partial; retry the failed shot before accepting.";
  } else {
    report.passed = true;
    report.reason = "The model chose Storyboard tools, edited, exported MP4 and produced SRT.";
  }
} catch (error) {
  report.reason = redactSecrets(error?.message || error);
}

if (process.env.VOO_ACCEPT_REPORT) {
  fs.writeFileSync(process.env.VOO_ACCEPT_REPORT, `${JSON.stringify(report, null, 2)}\n`);
}
console.log(JSON.stringify(report, null, 2));
process.exit(report.passed ? 0 : 1);

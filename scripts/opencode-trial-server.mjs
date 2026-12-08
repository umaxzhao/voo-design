/**
 * Anonymous trial proxy for one OpenCode Go model.
 *
 * The upstream key stays in the environment. Callers may only use the public
 * id `voo-trial`, which is rewritten to SubQ Savant 1.4 Free. Every other
 * model and path is rejected. This free model is not rate limited.
 */
import http from "node:http";

const PUBLIC_MODEL = "voo-trial";
const UPSTREAM_MODEL = "subq-savant-1.4-free";
const UPSTREAM_URL = "https://opencode.ai/inference/go/openai/v1/chat/completions";
const PORT = Number(process.env.PORT || 3017);
const MAX_BODY = 4 * 1024 * 1024;

const key = (process.env.OPENCODE_API_KEY || "").trim();
if (!key) {
  console.error("OPENCODE_API_KEY is missing");
  process.exit(1);
}

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("payloadTooLarge"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function rewriteModel(text) {
  let pending = "";
  return {
    push(chunk) {
      const combined = pending + chunk;
      const replaced = combined.replaceAll(UPSTREAM_MODEL, PUBLIC_MODEL);
      const keep = Math.min(UPSTREAM_MODEL.length - 1, replaced.length);
      pending = replaced.slice(replaced.length - keep);
      return replaced.slice(0, replaced.length - keep);
    },
    end() {
      const rest = pending.replaceAll(UPSTREAM_MODEL, PUBLIC_MODEL);
      pending = "";
      return rest;
    },
  };
}

async function handle(req, res) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept",
      "Access-Control-Max-Age": "86400",
    });
    res.end();
    return;
  }
  const path = (req.url || "").split("?")[0];
  if (req.method !== "POST" || path !== "/v1/ai/opencode/chat/completions") {
    send(res, 404, { error: "notFound" });
    return;
  }
  let raw;
  try {
    raw = await readBody(req);
  } catch (err) {
    send(res, err.status || 400, { error: err.status === 413 ? "payloadTooLarge" : "invalidRequest" });
    return;
  }
  let body;
  try {
    body = JSON.parse(raw.toString("utf8") || "{}");
  } catch {
    send(res, 400, { error: "invalidRequest" });
    return;
  }
  const requested = String(body.model || "");
  if (requested !== PUBLIC_MODEL && requested !== UPSTREAM_MODEL) {
    send(res, 403, { error: "modelNotAllowed" });
    return;
  }
  body.model = UPSTREAM_MODEL;
  // This model rejects a tool result carried in `content` once it parses the
  // JSON object. It accepts the same text only in `output`, with `content` absent.
  if (Array.isArray(body.messages)) {
    for (const message of body.messages) {
      if (message?.role !== "tool") continue;
      const output = typeof message.output === "string" || Array.isArray(message.output)
        ? message.output
        : typeof message.content === "string" || Array.isArray(message.content)
          ? message.content
          : JSON.stringify(message.content ?? "");
      message.output = output;
      delete message.content;
    }
  }
  if (body.max_tokens > 8192) body.max_tokens = 8192;
  if (body.max_completion_tokens > 8192) body.max_completion_tokens = 8192;
  const started = Date.now();
  let upstream;
  try {
    upstream = await fetch(UPSTREAM_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Accept: req.headers.accept || "text/event-stream, application/json",
        "x-opencode-session": `voo-${Date.now().toString(36)}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    send(res, 502, { error: "upstreamFailure" });
    return;
  }
  const type = upstream.headers.get("content-type") || "application/json";
  res.writeHead(upstream.status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "X-Accel-Buffering": "no",
  });
  const mask = rewriteModel();
  const reader = upstream.body?.getReader();
  if (!reader) {
    res.end(mask.end());
    return;
  }
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const visible = mask.push(decoder.decode(value, { stream: true }));
      if (visible) res.write(visible);
    }
    const rest = mask.push(decoder.decode()) + mask.end();
    if (rest) res.write(rest);
    res.end();
  } catch {
    res.end();
  } finally {
    console.log(
      JSON.stringify({
        status: upstream.status,
        ms: Date.now() - started,
        bytes: raw.length,
      }),
    );
  }
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(() => {
    if (!res.headersSent) send(res, 500, { error: "upstreamFailure" });
    else res.end();
  });
});
server.listen(PORT, "127.0.0.1", () => {
  console.log(`opencode trial listening on 127.0.0.1:${PORT}`);
});

/**
 * Qwen-SVG call entry and canvas import.
 *
 * Qwen-SVG emits ordinary SVG source as text (paths + gradients for images,
 * <text> for language, animation tags for video). VOO already has an SVG
 * importer, so the integration keeps the model's source SVG and hands it to
 * `svgBytesToVooFile`, which produces editable path/gradient/text layers.
 */

import { svgBytesToVooFile } from "../store/svg_document_io.js";
import { isSvgString } from "../editor/editor_svg_import.js";
import { localQwenSvgEndpoint, isQwenSvgEnabled } from "../../shared/qwen_svg_local.js";
import { readSseJson } from "./chat_stream.js";

const DEFAULT_MAX_TOKENS = 16384;
const REQUEST_TIMEOUT_MS = 180_000;

function failure(code, message = code, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

/** The one explicit "nothing to run" error: no released weights and no endpoint serving the model. */
function modelUnavailable() {
  return failure(
    "qwenSvgModelNotAvailable",
    "Qwen-SVG model is not available: upstream has not released weights and no local endpoint is serving it.",
  );
}

const COMMENT_BLOCK = /<!--[\s\S]*?-->/g;
const CDATA_BLOCK = /<!\[CDATA\[[\s\S]*?\]\]>/g;
const SCRIPT_BLOCK = /<script\b[^>]*>[\s\S]*?<\/script\s*>|<script\b[^>]*\/>/gi;
const STYLE_BLOCK = /<style\b[^>]*>[\s\S]*?<\/style\s*>|<style\b[^>]*\/>/gi;
const FOREIGN_OBJECT_BLOCK = /<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject\s*>|<foreignObject\b[^>]*\/>/gi;
const EVENT_HANDLER_ATTR = /\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;
const REFERENCE_ATTR = /\s+(?:xlink:href|href|src)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;
const EXTERNAL_URL = /^(?:(?:https?|ftp|file|data|blob|javascript):|\/\/)/i;
const EXTERNAL_URL_IN_CSS = /url\(\s*(['"]?)(?:(?:https?|ftp|file|data|blob|javascript):|\/\/)[^)]*\)/gi;
const ENTITY_DECLARATION = /<!ENTITY/i;

function attributeValue(token) {
  return String(token ?? "").trim().replace(/^["']|["']$/g, "");
}

/**
 * Extracts and sanitizes one complete SVG document from model prose / fences.
 *
 * Untrusted model markup is reduced to what VOO actually imports: script,
 * style, foreignObject, event handlers and external references never reach a
 * renderer or the retained source file. Entity declarations are rejected
 * instead of expanded. Internal `#id` references, paths, gradients and text
 * are kept. The scan is regex/linear, so deeply nested input does not recurse.
 */
export function extractQwenSvg(text) {
  const raw = String(text ?? "");
  const start = raw.search(/<svg(?=[\s>])/);
  const end = raw.lastIndexOf("</svg>");
  if (start < 0 || end < start) throw failure("qwenSvgEmpty", "Qwen-SVG returned no complete SVG document.");

  // A DTD entity declaration before the root is discarded with the prolog, so
  // check it first: expanding it later would be an XXE / entity-expansion risk.
  const prolog = raw.slice(0, start).replace(COMMENT_BLOCK, "").replace(SCRIPT_BLOCK, "").replace(STYLE_BLOCK, "");
  if (ENTITY_DECLARATION.test(prolog)) {
    throw failure("qwenSvgInvalid", "Qwen-SVG returned an SVG with an entity declaration.");
  }

  const svg = raw.slice(start, end + "</svg>".length);
  const sanitized = svg
    .replace(COMMENT_BLOCK, "")
    .replace(CDATA_BLOCK, "")
    .replace(SCRIPT_BLOCK, "")
    .replace(STYLE_BLOCK, "")
    .replace(FOREIGN_OBJECT_BLOCK, "")
    .replace(EVENT_HANDLER_ATTR, "")
    .replace(REFERENCE_ATTR, (match, token) => EXTERNAL_URL.test(attributeValue(token)) ? "" : match)
    .replace(EXTERNAL_URL_IN_CSS, "none");

  if (ENTITY_DECLARATION.test(sanitized) || /<(?:script|foreignObject)\b/i.test(sanitized) || !isSvgString(sanitized)) {
    throw failure("qwenSvgInvalid", "Qwen-SVG returned malformed or unsafe SVG markup.");
  }
  return sanitized;
}

/** Instructions that keep Qwen-SVG inside the SVG subset VOO can edit. */
export function buildQwenSvgPrompt(prompt, { width, height } = {}) {
  const clean = String(prompt ?? "").replace(/\s+/g, " ").trim();
  const w = Number.isFinite(Number(width)) ? Math.max(16, Math.round(Number(width))) : 512;
  const h = Number.isFinite(Number(height)) ? Math.max(16, Math.round(Number(height))) : 512;
  return [
    "You are Qwen-SVG. Reply with ONE complete SVG document and nothing else.",
    `Canvas: width="${w}" height="${h}" viewBox="0 0 ${w} ${h}".`,
    "Use <path> for shapes, <linearGradient>/<radialGradient> in <defs> for color, and <text> for real text.",
    "Keep the artwork editable: no <image>, no external URLs, no scripts.",
    "Request:",
    clean,
  ].join("\n");
}

function completionText(event) {
  if (event?.error) throw failure("qwenSvgProviderError", "The Qwen-SVG provider reported an inference error.");
  const choice = event?.choices?.[0];
  if (choice?.finish_reason && choice.finish_reason !== "stop") {
    throw failure("qwenSvgIncomplete", `Qwen-SVG stopped early (${choice.finish_reason}).`);
  }
  return choice?.delta?.content ?? choice?.message?.content ?? "";
}

/**
 * Calls the configured OpenAI-compatible endpoint and returns `{ svg, text, model }`.
 * Supports both streaming SSE and a single JSON completion, like other local
 * vector clients in this codebase.
 */
export async function requestQwenSvg({ prompt, signal, maxTokens, endpoint, fetch: fetchImpl } = {}) {
  let target = endpoint;
  if (!target) {
    // A corrupt or stale endpoint config means the model is not usable, not a crash.
    try { target = await localQwenSvgEndpoint(); } catch { target = null; }
  }
  if (!target?.url) throw modelUnavailable();
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const headers = { "Content-Type": "application/json" };
  if (target.apiKey) headers.Authorization = "Bearer " + target.apiKey;
  const body = {
    model: target.model,
    stream: true,
    temperature: 0,
    top_p: 1,
    max_tokens: Number.isFinite(Number(maxTokens)) && Number(maxTokens) > 0 ? Math.round(Number(maxTokens)) : DEFAULT_MAX_TOKENS,
    messages: [{ role: "user", content: String(prompt ?? "") }],
  };
  let response;
  try {
    response = await (fetchImpl ?? fetch)(target.url, {
      method: "POST",
      signal: requestSignal,
      headers,
      redirect: "error",
      credentials: "omit",
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (typeof error?.code === "string") throw error;
    throw failure("qwenSvgConnectionFailed", "Could not reach the Qwen-SVG endpoint.");
  }
  if (!response.ok) {
    const detail = await response.clone().text().catch(() => "");
    if (response.status === 404 || response.status === 503 || /model[^\n]{0,40}(not found|not available|unknown)/i.test(detail)) {
      throw modelUnavailable();
    }
    throw failure("qwenSvgHttpError", `Qwen-SVG provider returned HTTP ${response.status}.`, { status: response.status });
  }
  let text = "";
  if (response.headers?.get?.("content-type")?.includes("application/json")) {
    text = completionText(await response.json());
  } else {
    if (!response.body) throw failure("qwenSvgEmpty", "The Qwen-SVG provider returned no response body.");
    for await (const event of readSseJson(response.body, requestSignal)) {
      text += completionText(event);
    }
  }
  const svg = extractQwenSvg(text);
  return { svg, text, model: target.model };
}

/**
 * Imports Qwen-SVG output into the current canvas through the existing SVG
 * document importer. Returns the source SVG alongside the editable layers so
 * callers can persist it for later re-import.
 */
export function importQwenSvgToCanvas(editor, svgText, { x, y, name = "Qwen-SVG" } = {}) {
  if (!editor) throw failure("qwenSvgNoEditor", "Qwen-SVG import needs an editor.");
  let vooFile;
  try {
    vooFile = svgBytesToVooFile(new TextEncoder().encode(String(svgText ?? "")));
  } catch {
    throw failure("qwenSvgInvalid", "Qwen-SVG returned SVG that VOO could not import.");
  }
  const { width, height, nodes } = vooFile.document;
  if (!nodes.length) throw failure("qwenSvgEmpty", "Qwen-SVG returned no importable layers.");
  const bounds = { x: 0, y: 0, width, height };
  const point = {
    x: Number.isFinite(Number(x)) ? Number(x) : width / 2,
    y: Number.isFinite(Number(y)) ? Number(y) : height / 2,
  };
  let inserted;
  if (typeof editor.insertPreparedSvg === "function") {
    inserted = editor.insertPreparedSvg({ nodes, bounds, name }, point);
  } else {
    const doc = editor.getDoc?.() ?? editor.getDocument?.();
    if (!doc || !Array.isArray(doc.nodes)) throw failure("qwenSvgNoEditor", "The editor cannot import layers.");
    const dx = point.x - width / 2;
    const dy = point.y - height / 2;
    inserted = nodes.map((node) => ({
      ...node,
      x: Number.isFinite(node.x) ? node.x + dx : node.x,
      y: Number.isFinite(node.y) ? node.y + dy : node.y,
    }));
    editor.setDoc?.({ ...doc, nodes: [...doc.nodes, ...inserted] }, { commit: true });
    editor.selectExactly?.(inserted.filter((node) => node.kind !== "group").map((node) => node.id));
  }
  const drawings = (inserted ?? []).filter((node) => node?.kind !== "group");
  const group = (inserted ?? []).find((node) => node?.kind === "group");
  return {
    ok: true,
    method: "qwen-svg",
    name,
    width,
    height,
    groupId: group?.id ?? null,
    layerIds: (inserted ?? []).map((node) => node.id),
    drawingIds: drawings.map((node) => node.id),
    kinds: [...new Set((inserted ?? []).map((node) => node.kind))],
    gradientLayers: drawings.filter((node) => String(node.fill ?? "").includes("gradient")).length,
    textLayers: drawings.filter((node) => node.kind === "text").length,
    pathLayers: drawings.filter((node) => node.kind === "path").length,
    sourceSvg: String(svgText ?? ""),
    vooFile,
  };
}

/**
 * Full experimental entry: check the switch, ask Qwen-SVG, import the result.
 * `requestSvg` is injectable so the import path can be exercised without weights.
 */
export async function generateQwenSvgArtwork({
  prompt,
  editor,
  x,
  y,
  width,
  height,
  name = "Qwen-SVG artwork",
  signal,
  requestSvg,
  enabled,
} = {}) {
  const switchedOn = enabled ?? await isQwenSvgEnabled();
  if (!switchedOn) {
    throw failure("qwenSvgDisabled", "Qwen-SVG is experimental and disabled. Enable it in vector settings first.");
  }
  const request = requestSvg ?? requestQwenSvg;
  const response = await request({ prompt: buildQwenSvgPrompt(prompt, { width, height }), signal, width, height });
  const svg = typeof response === "string" ? response : response?.svg;
  if (!svg) throw failure("qwenSvgEmpty", "Qwen-SVG returned no SVG.");
  return importQwenSvgToCanvas(editor, svg, { x, y, name });
}

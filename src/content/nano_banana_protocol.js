/**
 * Nano Banana structured design protocol.
 *
 * Accepted reply shape:
 * {
 *   "version": 1,
 *   "kind": "nano-banana-layers",
 *   "layers": [ ... ],
 *   "assets": { "asset-1": { "mime": "image/png", "dataUrl": "data:image/png;base64,..." } }
 * }
 *
 * Layers are normalized to text, shape, svg or image. Nothing is uploaded:
 * this module only parses a reply the provider already returned.
 */

export const NANO_BANANA_KIND = "nano-banana-layers";
export const NANO_BANANA_VERSION = 1;
export const NANO_BANANA_QUEUE_LIMIT = 5;
export const NANO_BANANA_MAX_LAYERS = 200;
export const NANO_BANANA_MAX_TEXT = 5000;
export const NANO_BANANA_MAX_ASSET_BYTES = 32 * 1024 * 1024;

const RASTER_ASSET = /^data:image\/(png|jpe?g|webp|gif|avif);base64,/i;
const SVG_ASSET = /^data:image\/svg\+xml(;base64)?,/i;
const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([^)]{1,60}\)|transparent)$/i;
const SHAPE_KINDS = new Set(["rect", "ellipse", "path"]);

function coded(code, message) {
  return Object.assign(new Error(message || code), { code });
}

const finite = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const positive = (value, fallback = 1) => Math.max(1, finite(value, fallback));
const color = (value, fallback) => (typeof value === "string" && COLOR.test(value.trim()) ? value.trim() : fallback);

/** Pull the first JSON object out of a fenced or plain model reply. */
export function extractProtocolJson(text) {
  if (typeof text !== "string") return null;
  const fenced = text.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/i);
  const body = fenced?.[1] ?? text;
  const start = body.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < body.length; index += 1) {
    const char = body[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        try { return JSON.parse(body.slice(start, index + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

function parseAsset(id, asset) {
  if (!asset || typeof asset !== "object") throw coded("invalidAsset", `Asset ${id} must be an object`);
  const dataUrl = typeof asset.dataUrl === "string" ? asset.dataUrl.trim() : "";
  if (!RASTER_ASSET.test(dataUrl) && !SVG_ASSET.test(dataUrl)) {
    throw coded("invalidAsset", `Asset ${id} must be a self-contained image data URL`);
  }
  if (dataUrl.length > NANO_BANANA_MAX_ASSET_BYTES) throw coded("assetTooLarge", `Asset ${id} is too large`);
  const mime = typeof asset.mime === "string" ? asset.mime.slice(0, 80) : dataUrl.slice(5, dataUrl.indexOf(";"));
  return Object.freeze({ id, mime, dataUrl });
}

function parseLayer(layer, index, assets) {
  if (!layer || typeof layer !== "object") throw coded("invalidLayer", `Layer ${index} must be an object`);
  const id = typeof layer.id === "string" && layer.id.trim() ? layer.id.trim().slice(0, 80) : `layer-${index + 1}`;
  const name = typeof layer.name === "string" && layer.name.trim() ? layer.name.trim().slice(0, 120) : id;
  const type = String(layer.type || "").toLowerCase();
  const box = {
    id, name,
    x: finite(layer.x), y: finite(layer.y),
    width: positive(layer.width, 1), height: positive(layer.height, 1),
  };
  if (type === "text") {
    const text = typeof layer.text === "string" ? layer.text.slice(0, NANO_BANANA_MAX_TEXT) : "";
    if (!text) throw coded("invalidLayer", `Text layer ${id} has no text`);
    return Object.freeze({ ...box, type, text, style: Object.freeze({
      fill: color(layer.style?.fill ?? layer.fill, "#ffffff"),
      fontSize: positive(layer.style?.fontSize ?? layer.fontSize, 16),
      fontWeight: String(layer.style?.fontWeight ?? layer.fontWeight ?? "normal").slice(0, 20),
    }) });
  }
  if (type === "shape") {
    const kind = String(layer.kind || layer.shape || "rect").toLowerCase();
    if (!SHAPE_KINDS.has(kind)) throw coded("invalidLayer", `Shape layer ${id} has an unsupported kind`);
    return Object.freeze({ ...box, type, kind, points: Array.isArray(layer.points) ? layer.points.slice(0, 5000) : undefined,
      fill: color(layer.fill, "#d4d4d4"), stroke: color(layer.stroke, "transparent"), strokeWidth: Math.max(0, finite(layer.strokeWidth)) });
  }
  if (type === "svg") {
    const svg = typeof layer.svg === "string" ? layer.svg.trim().slice(0, 180_000) : "";
    if (!/^<svg[\s>]/i.test(svg)) throw coded("invalidLayer", `SVG layer ${id} has no <svg> markup`);
    return Object.freeze({ ...box, type, svg });
  }
  if (type === "image") {
    const assetId = typeof layer.assetId === "string" ? layer.assetId : "";
    if (!assets[assetId]) throw coded("invalidLayer", `Image layer ${id} references a missing asset`);
    return Object.freeze({ ...box, type, assetId, fit: layer.fit === "contain" ? "contain" : "cover" });
  }
  throw coded("invalidLayer", `Layer ${id} has an unsupported type: ${layer.type}`);
}

export function parseNanoBananaProtocol(text) {
  const raw = typeof text === "string" ? extractProtocolJson(text) : text;
  if (!raw) throw coded("noProtocol", "No structured design protocol found in the reply");
  if (Number(raw.version) !== NANO_BANANA_VERSION) throw coded("unsupportedVersion", `Unsupported protocol version: ${raw.version}`);
  if (raw.kind !== NANO_BANANA_KIND) throw coded("unsupportedKind", `Unsupported protocol kind: ${raw.kind}`);
  if (!Array.isArray(raw.layers) || raw.layers.length === 0) throw coded("invalidLayer", "layers[] is empty");
  if (raw.layers.length > NANO_BANANA_MAX_LAYERS) throw coded("tooManyLayers", `layers[] exceeds ${NANO_BANANA_MAX_LAYERS}`);
  const assets = {};
  for (const [id, asset] of Object.entries(raw.assets ?? {})) assets[id] = parseAsset(id, asset);
  const layers = raw.layers.map((layer, index) => parseLayer(layer, index, assets));
  return Object.freeze({ version: NANO_BANANA_VERSION, kind: NANO_BANANA_KIND, layers: Object.freeze(layers), assets: Object.freeze(assets) });
}

/** Keep the first `limit` payloads and report the rest instead of dropping them silently. */
export function planNanoBananaQueue(payloads, limit = NANO_BANANA_QUEUE_LIMIT) {
  const list = Array.isArray(payloads) ? payloads : [];
  return { accepted: list.slice(0, limit), overflow: list.slice(limit) };
}

/** Sequential queue with per-item failure isolation; one bad reply never cancels the rest. */
export async function runNanoBananaQueue(payloads, { limit = NANO_BANANA_QUEUE_LIMIT, run, onResult } = {}) {
  if (typeof run !== "function") throw new TypeError("run must be a function");
  const { accepted, overflow } = planNanoBananaQueue(payloads, limit);
  const results = [];
  for (let index = 0; index < accepted.length; index += 1) {
    let result;
    try {
      result = { index, ok: true, value: await run(accepted[index], index) };
    } catch (error) {
      result = { index, ok: false, error: error?.message || String(error), code: error?.code || "itemFailed" };
    }
    results.push(result);
    onResult?.(result);
  }
  return { results, overflow };
}

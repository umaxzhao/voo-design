import { getStoredCustomProviders, isCustomProviderId, isValidCustomBaseUrl } from "../../shared/custom_providers.js";
import { PROVIDER_MODELS_KEY, providerModelList } from "../../shared/provider_models.js";
import { UNLIMITED_SVG_TIMEOUT_MS } from "../../shared/cli_bridge_protocol.js";
import { getSettingAsync } from "../../shared/settings.js";
import { credentialArea } from "../../shared/providers/credential_store.js";
import { resolveChatCompletionsUrl } from "../../shared/chat_completions_url.js";
import { isUnlimitedSvgModel, localUnlimitedSvgEndpoint } from "../../shared/unlimited-svg-local.js";
import { resolveLocalEngineUnlimitedSvgEndpoint } from "../../shared/voo_engine_client.js";
import { getActiveBotModelAsync } from "./agent-model-selection.js";
import { readSseJson } from "./chat_stream.js";
import { abortable } from "./abortable.js";

const INPUT_SIZE = 2048;

async function modelEndpoint() {
  const engineEndpoint = await resolveLocalEngineUnlimitedSvgEndpoint();
  if (engineEndpoint) return engineEndpoint;
  const local = await localUnlimitedSvgEndpoint();
  if (local) return local;
  const catalog = await getSettingAsync(PROVIDER_MODELS_KEY);
  const selected = await getActiveBotModelAsync();
  const matches = [];
  for (const provider of getStoredCustomProviders()) {
    if (!isCustomProviderId(provider?.id) || (provider.protocol ?? "openai") !== "openai") continue;
    const models = [...(Array.isArray(provider.models) ? provider.models : []), ...providerModelList(catalog, provider.id, "text")];
    const ids = models.map(model => typeof model === "string" ? model : model?.id).filter(isUnlimitedSvgModel);
    if (!ids.length) continue;
    const prefix = "api:" + encodeURIComponent(provider.id) + ":";
    const chosen = ids.find(id => prefix + encodeURIComponent(id) === selected);
    matches.push({ provider, model: chosen ?? ids[0], selected: Boolean(chosen) });
  }
  if (!matches.length) throw Object.assign(new Error("Configure an OpenAI-compatible provider with the Unlimited-SVG model."), { code: "unlimitedSvgProviderMissing" });
  const match = matches.length === 1 ? matches[0] : matches.find(entry => entry.selected);
  if (!match) throw Object.assign(new Error("Select the Unlimited-SVG model from the intended provider."), { code: "unlimitedSvgProviderAmbiguous" });

  const baseUrl = match.provider.defaultBaseUrl;
  if (!isValidCustomBaseUrl(baseUrl)) throw new Error("Unlimited-SVG provider URL is invalid.");
  const url = new URL(resolveChatCompletionsUrl(baseUrl)).href;
  for (const scope of ["session", "local"]) {
    const key = "ciw.provider." + match.provider.id + "." + scope;
    const stored = (await credentialArea(scope)?.get(key))?.[key];
    if (!stored?.apiKey) continue;
    if (!isValidCustomBaseUrl(stored.baseUrl) || new URL(resolveChatCompletionsUrl(stored.baseUrl)).href !== url) {
      throw Object.assign(new Error("The saved credential does not match the configured Unlimited-SVG endpoint."), {
        code: "unlimitedSvgProviderEndpointMismatch",
      });
    }
    return { url, apiKey: stored.apiKey, model: match.model };
  }
  return { url, model: match.model };
}

// ImageOps.pad uses Python's round-to-even for the resized edge and its centering.
function roundPixel(value) {
  const low = Math.floor(value);
  return value - low === 0.5 ? low + low % 2 : Math.round(value);
}

function prepareImage({ data, width, height }, inputSize = INPUT_SIZE) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || data?.length !== width * height * 4) {
    throw new Error("Unlimited-SVG requires a nonempty RGBA bitmap.");
  }
  const source = document.createElement("canvas");
  source.width = width;
  source.height = height;
  const pixels = source.getContext("2d");
  const image = pixels.createImageData(width, height);
  image.data.set(data);
  pixels.putImageData(image, 0, 0);
  pixels.globalCompositeOperation = "destination-over";
  pixels.fillStyle = "#ffffff";
  pixels.fillRect(0, 0, width, height);

  const square = document.createElement("canvas");
  square.width = square.height = inputSize;
  const ctx = square.getContext("2d");
  ctx.fillStyle = "#7f7f7f";
  ctx.fillRect(0, 0, inputSize, inputSize);
  const scale = inputSize / Math.max(width, height);
  const w = Math.max(1, roundPixel(width * scale));
  const h = Math.max(1, roundPixel(height * scale));
  const x = roundPixel((inputSize - w) / 2);
  const y = roundPixel((inputSize - h) / 2);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, x, y, w, h);
  const url = square.toDataURL("image/png");
  if (!url.startsWith("data:image/png;base64,")) throw new Error("Could not encode the Unlimited-SVG input as PNG.");
  return { url, contentBox: { x: x / inputSize, y: y / inputSize, width: w / inputSize, height: h / inputSize } };
}

function completionText(event, { allowLengthTruncation = false } = {}) {
  if (event.error) throw new Error("The Unlimited-SVG provider reported an inference error.");
  const choice = event.choices?.[0];
  if (choice?.finish_reason && choice.finish_reason !== "stop") {
    if (!(allowLengthTruncation && choice.finish_reason === "length")) {
      throw new Error("Unlimited-SVG returned an incomplete completion (" + choice.finish_reason + ").");
    }
  }
  return choice?.delta?.content ?? choice?.message?.content ?? "";
}

function extractSvg(text) {
  // vLLM can wrap the SVG in explanation, markdown or model-specific tokens.
  const start = text.search(/<svg(?=[\s>])/);
  const end = text.lastIndexOf("</svg>");
  if (start < 0 || end < start || /<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error("Unlimited-SVG returned an incomplete or invalid SVG.");
  const svg = text.slice(start, end + "</svg>".length);
  const root = new DOMParser().parseFromString(svg, "application/xml").documentElement;
  if (root.localName !== "svg" || root.getElementsByTagName("parsererror").length) throw new Error("Unlimited-SVG returned malformed XML.");
  return svg;
}

/** Extracts a valid, closed partial <svg> prefix from an in-flight SSE stream for live side-by-side drawing. */
export function extractPartialSvg(text) {
  const start = text.search(/<svg(?=[\s>])/);
  if (start < 0 || /<!DOCTYPE|<!ENTITY/i.test(text)) return null;
  const openEnd = text.indexOf(">", start);
  if (openEnd < 0) return null;
  const body = text.slice(openEnd + 1);
  // Wait until <defs> is closed if opened, so we never split inside a gradient/filter definition.
  if (/<defs(?:\s[^>]*)?>/i.test(body) && !/<\/defs>/i.test(body)) return null;
  // Trim back to the last complete closed SVG shape/group element so XML parsing succeeds.
  const closeMatch = body.match(/([\s\S]*(?:<(?:path|rect|circle|ellipse|polygon|polyline|line)\b[^>]*\/>|<\/(?:path|rect|circle|ellipse|polygon|polyline|line|text|g)>))/);
  if (!closeMatch) return null;
  const fragment = closeMatch[1];
  const openGroups = (fragment.match(/<g(?:\s[^>]*)?(?<!\/)>/g) || []).length;
  const closeGroups = (fragment.match(/<\/g>/g) || []).length;
  const missingCloses = "</g>".repeat(Math.max(0, openGroups - closeGroups));
  const candidate = `${text.slice(start, openEnd + 1)}${fragment}${missingCloses}</svg>`;
  try {
    const root = new DOMParser().parseFromString(candidate, "application/xml").documentElement;
    if (root.localName !== "svg" || root.getElementsByTagName("parsererror").length) return null;
    return candidate;
  } catch {
    return null;
  }
}

/** Submit only this bitmap to its configured image-to-SVG endpoint. */
export async function requestUnlimitedSvg(bitmap, { signal: callerSignal, onPartialSvg, maxTokens } = {}) {
  const deadline = AbortSignal.timeout(UNLIMITED_SVG_TIMEOUT_MS);
  const signal = callerSignal ? AbortSignal.any([callerSignal, deadline]) : deadline;
  const { url, apiKey, model } = await abortable(modelEndpoint, signal);
  signal?.throwIfAborted();
  // Local llama-server Qwen2.5-VL degrades when small bitmaps are 4x-upscaled to 2048x2048;
  // keep native resolution (clamped to 256..1024) for crisp, complete local vectorization.
  const isLocalEngineEndpoint = typeof url === "string" && url.includes("/v1/unlimited-svg/");
  const targetInputSize = isLocalEngineEndpoint
    ? Math.max(256, Math.min(1024, Math.max(bitmap?.width || 512, bitmap?.height || 512)))
    : INPUT_SIZE;
  const image = prepareImage(bitmap, targetInputSize);
  const resolvedMaxTokens =
    Number.isFinite(Number(maxTokens)) && Number(maxTokens) >= 1024
      ? Math.min(30000, Math.round(Number(maxTokens)))
      : (isLocalEngineEndpoint ? 16000 : 30000);
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = "Bearer " + apiKey;
  const response = await fetch(url, {
    method: "POST", signal, headers, redirect: "error", credentials: "omit",
    body: JSON.stringify({
      model,
      stream: true,
      temperature: 0,
      top_p: 1,
      top_k: 0,
      repetition_penalty: 1,
      max_tokens: resolvedMaxTokens,
      messages: [{ role: "user", content: [
        { type: "image_url", image_url: { url: image.url } },
        // Local llama-server already injects the vision placeholder for image_url;
        // sending a literal "<image> " prefix corrupts Qwen2.5-VL spatial attention and drops shapes.
        { type: "text", text: isLocalEngineEndpoint ? "SVG:" : "<image> SVG:" },
      ] }],
    }),
  });
  if (!response.ok) throw new Error("Unlimited-SVG provider returned HTTP " + response.status + ".");
  let text = "";
  let lastEmitAt = 0;
  let lastEmitLen = 0;
  const completionOpts = { allowLengthTruncation: isLocalEngineEndpoint };
  if (response.headers.get("content-type")?.includes("application/json")) {
    text = completionText(await response.json(), completionOpts);
  } else {
    if (!response.body) throw new Error("The Unlimited-SVG provider returned no response body.");
    for await (const event of readSseJson(response.body, signal)) {
      const chunk = completionText(event, completionOpts);
      if (!chunk) continue;
      text += chunk;
      if (typeof onPartialSvg === "function" && (chunk.includes(">") || text.length - lastEmitLen >= 256)) {
        const now = Date.now();
        if (now - lastEmitAt >= 180) {
          const partial = extractPartialSvg(text);
          if (partial && partial.length > lastEmitLen) {
            lastEmitAt = now;
            lastEmitLen = partial.length;
            try { onPartialSvg({ svg: partial, contentBox: image.contentBox }); } catch { /* preview is best-effort */ }
          }
        }
      }
    }
  }
  signal?.throwIfAborted();
  let finalSvg;
  try {
    finalSvg = extractSvg(text);
  } catch (err) {
    // If a complex local illustration hit the context limit, salvage all already-emitted valid vector paths.
    const salvaged = isLocalEngineEndpoint ? extractPartialSvg(text) : null;
    if (!salvaged) throw err;
    finalSvg = salvaged;
  }
  return { svg: finalSvg, contentBox: image.contentBox };
}

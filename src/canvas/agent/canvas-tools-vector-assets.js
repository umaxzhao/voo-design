import { commitAssetExpansion } from "./agent-asset-transaction.js";
import { parseSvgToNodes } from "./svg_to_nodes.js";
import { TOOL_ERROR, assetTargetGuard, requireEditor, invalidArgs, toolError, finiteOrNull, placementFor, createVectorNodes, groupNodes } from "./canvas-asset-shared.js";
import { resolveConfiguredImageGenerator } from "./html_pipeline/images.js";
import {
  buildVectorConceptPrompt,
  dataUrlToRgbaBitmap,
  isUnlimitedSvgReady,
  vectorizeConceptBitmap,
} from "./vector_generation.js";
/* ------------------------------------------------------------------ generate_vector */

export const GENERATE_VECTOR_SCHEMA = Object.freeze({
  type: "function",
  function: {
    name: "generate_vector",
    description: "Generate original vector artwork (logo, emblem, icon, editorial illustration, mascot) for a prompt and place it on the canvas as crisp editable vector paths. Automatically uses Unlimited-SVG (via flat concept raster + Unlimited-SVG local vector model) when installed for studio-grade curves and clean layers, falling back to LLM SVG when unavailable. Qwen-SVG (experimental, opt-in) can be chosen explicitly. Returns {layerIds, groupId, width, height, method, warnings}.",
    parameters: {
      type: "object",
      properties: {
        prompt: {
          type: "string",
          description: "What to draw: subject, style, palette, composition."
        },
        width: {
          type: "number",
          description: "Target width in px (default 400)."
        },
        height: {
          type: "number",
          description: "Target height in px (default 400)."
        },
        x: {
          type: "number",
          description: "Optional canvas x for the artwork origin."
        },
        y: {
          type: "number",
          description: "Optional canvas y for the artwork origin."
        },
        name: {
          type: "string",
          description: "Optional group/layer name."
        },
        method: {
          type: "string",
          enum: ["auto", "unlimited-svg", "qwen-svg", "llm"],
          description: "Vector generation engine: 'auto' (default, prefers Unlimited-SVG when installed), 'unlimited-svg', 'qwen-svg' (experimental local model), or 'llm'."
        }
      },
      required: ["prompt"]
    }
  }
});
const VECTOR_SYSTEM_PROMPT = ["You are a vector illustrator. Reply with ONE complete SVG document and nothing else.", "Rules:", "- Root: <svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 W H\">.", "- Only <path>, <rect>, <circle>, <ellipse>, <line>, <polygon>, <polyline> and <g> elements.", "- Flat vector style, at most 6 colors plus transparent, at most 60 elements.", "- No text, no images, no gradients, no filters, no scripts, no external references.", "- Geometry must fit inside the viewBox with a small margin."].join("\n");
function extractSvg(text) {
  const raw = String(text ?? "").trim();
  const fenced = /```(?:svg|xml)?\s*([\s\S]*?)```/i.exec(raw);
  const source = fenced ? fenced[1] : raw;
  const start = source.indexOf("<svg");
  const end = source.lastIndexOf("</svg>");
  if (start === -1 || end === -1 || end <= start) return null;
  return source.slice(start, end + 6);
}
export async function generateVector(args = {}, context = {}) {
  const editor = requireEditor(context);
  const assertTarget = assetTargetGuard(editor, context.signal);
  const prompt = String(args.prompt ?? "").trim();
  if (!prompt) invalidArgs(TOOL_ERROR.INVALID_ARGS, "prompt is required.");
  const width = Math.max(16, Math.min(2048, finiteOrNull(args.width) ?? 400));
  const height = Math.max(16, Math.min(2048, finiteOrNull(args.height) ?? 400));
  const method = ["auto", "unlimited-svg", "qwen-svg", "llm"].includes(args.method) ? args.method : "auto";
  const origin = {
    x: finiteOrNull(args.x) ?? placementFor(editor, width, height).x,
    y: finiteOrNull(args.y) ?? 0
  };

  if (method === "qwen-svg") {
    const { generateQwenSvgArtwork } = await import("./qwen_svg.js");
    const art = await generateQwenSvgArtwork({
      prompt,
      editor,
      x: origin.x + width / 2,
      y: origin.y + height / 2,
      width,
      height,
      name: args.name ?? "Qwen-SVG artwork",
      signal: context.signal,
      requestSvg: context.requestQwenSvg,
    });
    assertTarget();
    return {
      ok: true,
      method: "qwen-svg",
      layerIds: art.layerIds,
      groupId: art.groupId ?? null,
      x: origin.x,
      y: origin.y,
      width: art.width,
      height: art.height,
      warnings: [],
      note: "Qwen-SVG layers are placed on canvas; the source SVG is returned as sourceSvg for re-import.",
      sourceSvg: art.sourceSvg,
    };
  }

  // Prefer Unlimited-SVG (FLUX.2 flat concept raster -> Unlimited-SVG vectorization) when installed for pro-grade vector curves.
  if (method !== "llm") {
    const readyState = context.unlimitedSvgReady !== undefined
      ? { ready: Boolean(context.unlimitedSvgReady) }
      : await isUnlimitedSvgReady();
    if (readyState.ready || method === "unlimited-svg") {
      try {
        const imageGen = context.imageGenerator ?? await resolveConfiguredImageGenerator({ preferLocal: true });
        if (!imageGen) throw new Error("No local or configured image generator available for Unlimited-SVG concept rendering.");
        const concept = await imageGen({
          prompt: buildVectorConceptPrompt(prompt),
          frame: { width, height },
          signal: context.signal ?? new AbortController().signal,
        });
        assertTarget();
        const decode = context.decodeBitmap ?? dataUrlToRgbaBitmap;
        const bitmap = await decode(concept?.src, 512);
        if (!bitmap) throw new Error("Could not decode concept image into RGBA bitmap.");
        const bounds = { x: origin.x, y: origin.y, width, height };
        const art = await vectorizeConceptBitmap({
          bitmap,
          bounds,
          name: args.name ?? "Vector art",
          transparentBackdrop: true,
          maxTokens: Math.max(width, height) <= 180 ? 8000 : 14000,
          signal: context.signal,
          requestSvg: context.requestUnlimitedSvg,
        });
        assertTarget();
        if (typeof editor.insertPreparedSvg === "function") {
          editor.insertPreparedSvg(art, { x: bounds.x + width / 2, y: bounds.y + height / 2 });
          editor.selectExactly?.([art.frame.id]);
        } else {
          const doc = editor.getDocument?.() ?? editor.getDoc?.();
          if (doc && Array.isArray(doc.nodes)) {
            editor.setDoc?.({ ...doc, nodes: [...doc.nodes, ...art.nodes] }, { commit: true });
          }
        }
        return {
          ok: true,
          method: "unlimited-svg",
          layerIds: art.drawings.map((node) => node.id),
          groupId: art.frame.id,
          x: bounds.x,
          y: bounds.y,
          width,
          height,
          warnings: art.warnings,
          note: "Layered editable vector artwork from Unlimited-SVG is already placed and selected on canvas. Do not redraw crude primitive shapes over it.",
        };
      } catch (err) {
        if (context.signal?.aborted) throw err;
        // Fall back only when Unlimited-SVG was unavailable. If it was ready
        // and failed, surface the failure instead of silently switching engines.
        if (method === "unlimited-svg" || readyState.ready) throw err;
      }
    }
  }

  if (!context.llm?.complete) {
    throw toolError(TOOL_ERROR.VECTOR_NEEDS_API_MODEL, "Vector generation needs an in-app API agent model. Switch to an API provider, or use build_layout path nodes with SVG d data to create editable vectors from an external MCP client; vectorize_image can trace a flat raster layer.");
  }
  const text = await context.llm.complete({
    system: VECTOR_SYSTEM_PROMPT,
    user: `Draw this as vector artwork: ${prompt}\nCanvas: ${width}x${height}. Use viewBox="0 0 ${width} ${height}".`,
    signal: context.signal
  });
  assertTarget();
  const svg = extractSvg(text);
  if (!svg) throw toolError(TOOL_ERROR.VECTOR_EMPTY, "The model did not return an SVG document.");
  const parsed = parseSvgToNodes(svg, {
    targetWidth: width,
    targetHeight: height
  });
  if (!parsed.nodes.length) throw toolError(TOOL_ERROR.VECTOR_EMPTY, parsed.warnings.join("; ") || "SVG had no drawable elements.");
  return commitAssetExpansion(editor, () => {
    const layerIds = createVectorNodes(editor, parsed.nodes, origin);
    if (!layerIds.length) throw toolError(TOOL_ERROR.VECTOR_EMPTY, "Could not create any vector layer.");
    const groupId = groupNodes(editor, layerIds, args.name ?? "Vector art");
    return {
      ok: true,
      method: "llm",
      layerIds,
      groupId,
      x: origin.x,
      y: origin.y,
      width,
      height,
      warnings: parsed.warnings
    };
  }, "AI: Generate vector");
}

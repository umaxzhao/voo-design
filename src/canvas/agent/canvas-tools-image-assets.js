import { useDesignStore } from "../../store/design_store.js";
import { getSetting } from "../../shared/settings.js";
import { dataUrlToBlob } from "../../shared/db_wire.js";
import { runImageJob } from "./image_generation.js";
import { resolveLocalEngineImageConfig } from "../../shared/voo_engine_client.js";
import { traceBitmapToPaths } from "./image_trace.js";
import { traceBitmapToCenterlines } from "./image_centerline_trace.js";
import { commitAssetExpansion } from "./agent-asset-transaction.js";
import { TOOL_ERROR, SETTING, assetTargetGuard, requireEditor, nodeOf, toolError, invalidArgs, finiteOrNull, transformPathData, groupNodes } from "./canvas-asset-shared.js";
/* ------------------------------------------------------------------ vectorize_image */

export const VECTORIZE_IMAGE_SCHEMA = Object.freeze({
  type: "function",
  function: {
    name: "vectorize_image",
    description: "Convert a raster layer to editable vector artwork. Local tracing is the default for flat logos, " + "marks, icons or posters. Method rustorizer runs the local Rustorizer WASM vectorizer for smooth curves, circles and gradients. Explicit unlimited-svg sends the image to the configured multimodal SVG provider. mode=line traces stroke centerlines (text, icons, line art) and emits editable stroked paths instead of filled outlines.",
    parameters: {
      type: "object",
      properties: {
        layerId: {
          type: "string",
          description: "Image layer to trace."
        },
        method: { type: "string", enum: ["local", "rustorizer", "unlimited-svg"], description: "Vectorization method (default local)." },
        mode: {
          type: "string",
          enum: ["fill", "line"],
          description: "fill (default) traces closed filled outlines; line traces stroke centerlines for text, icons and line art. Line mode uses the local tracer."
        },
        threshold: {
          type: "number",
          description: "Line mode ink luminance cutoff 0-255 (default 128); transparent sources use alpha instead."
        },
        detail: {
          type: "number",
          description: "Line mode detail 1-10 (default 5); higher keeps more vertices and shorter strokes."
        },
        strokeWidth: {
          type: "number",
          description: "Line mode stroke width in bitmap pixels (default 1)."
        },
        colors: {
          type: "number",
          description: "Palette size 2-16 (default 6)."
        },
        minArea: {
          type: "number",
          description: "Drop contours smaller than this pixel area (default 24)."
        },
        width: {
          type: "number",
          description: "Output width (default: source width)."
        },
        height: {
          type: "number",
          description: "Output height (default: keep aspect)."
        },
        x: {
          type: "number",
          description: "Optional canvas x (default: right of source)."
        },
        y: {
          type: "number",
          description: "Optional canvas y."
        },
        name: {
          type: "string"
        }
      },
      required: ["layerId"]
    }
  }
});
function imageSourceOf(node, editor = null) {
  if (!node) return null;
  if (typeof node.src === "string") return node.src;
  const fills = [node.fill, ...(node.fills ?? [])].flat().filter(Boolean);
  for (const fill of fills) {
    if (fill?.type === "image" && typeof fill.url === "string") return fill.url;
  }
  // Imported/pasted projects normally keep bitmap IDs, not public source URLs.
  return node.imageId ? editor?.exportNodePng?.(node.id) ?? null : null;
}
async function decodeImageToBitmap(url) {
  if (typeof createImageBitmap === "function" && typeof fetch === "function" && /^https?:|^blob:|^data:/.test(url)) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Image download failed: HTTP ${response.status}`);
      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob);
      try {
        const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(bitmap.width, bitmap.height) : null;
        if (canvas) {
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Image decoding canvas unavailable");
          ctx.drawImage(bitmap, 0, 0);
          const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
          return {
            data: imageData.data,
            width: bitmap.width,
            height: bitmap.height
          };
        }
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall through to the Image element path.
    }
  }
  if (typeof Image === "undefined" || typeof document === "undefined") return null;
  const image = await new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  if (!image) return null;
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth ?? image.width;
  canvas.height = image.naturalHeight ?? image.height;
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return {
    data: imageData.data,
    width: canvas.width,
    height: canvas.height
  };
}
async function imageUrlToBytes(url, signal) {
  if (url.startsWith("data:")) return new Uint8Array(await dataUrlToBlob(url).arrayBuffer());
  if (/^(https?:|blob:)/.test(url)) {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`Image download failed: HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  }
  return null;
}

export async function vectorizeImage(args = {}, context = {}) {
  const method = args.method === undefined ? "local" : args.method;
  if (!["local", "rustorizer", "unlimited-svg"].includes(method)) invalidArgs(TOOL_ERROR.INVALID_ARGS, "Unsupported vectorization method.");
  const mode = args.mode === undefined ? "fill" : args.mode;
  if (!["fill", "line"].includes(mode)) invalidArgs(TOOL_ERROR.INVALID_ARGS, "Unsupported vectorization mode.");
  if (mode === "line" && method !== "local") invalidArgs(TOOL_ERROR.INVALID_ARGS, "Line mode is only supported by the local tracer.");
  const editor = context.editor ?? requireEditor(context);
  const assertTarget = assetTargetGuard(editor, context.signal);
  const source = nodeOf(editor, args.layerId);
  if (!source) throw toolError(TOOL_ERROR.NODE_NOT_FOUND, `Unknown layerId: ${args.layerId}`);
  if ((method === "unlimited-svg" || method === "rustorizer") && source.kind !== "image") {
    throw toolError(TOOL_ERROR.IMAGE_SOURCE_REQUIRED, "Image vectorization requires an image layer.");
  }
  const registered = globalThis.window?.__vooEditor === editor;
  const { activeDocumentId, editingNodeId } = useDesignStore.getState();
  const assertSource = () => {
    assertTarget();
    const store = useDesignStore.getState();
    if ((registered && globalThis.window?.__vooEditor !== editor) || store.activeDocumentId !== activeDocumentId || store.editingNodeId !== editingNodeId) {
      throw toolError(TOOL_ERROR.INVALID_ARGS, "The target editor or document changed.");
    }
    const current = nodeOf(editor, source.id);
    if (!current) throw toolError(TOOL_ERROR.NODE_NOT_FOUND, "The source layer was removed.");
    return current;
  };
  assertSource();
  let renderedBounds;
  const resolveImageUrl = () => {
    const rendered = (method === "unlimited-svg" || method === "rustorizer") ? editor.exportSelectionPng?.([source.id]) : null;
    renderedBounds = rendered?.bounds;
    const url = rendered?.dataUrl ?? editor.exportNodePng?.(source.id) ?? imageSourceOf(source, editor);
    if (!url) throw toolError(TOOL_ERROR.IMAGE_SOURCE_REQUIRED, "The layer has no raster source; select an image layer.");
    return url;
  };
  const decode = async () => {
    const url = resolveImageUrl();
    const bitmap = await (context.decodeImage ?? decodeImageToBitmap)(url);
    if (!bitmap?.data?.length) throw toolError(TOOL_ERROR.IMAGE_SOURCE_REQUIRED, "Could not decode the source image (a data URL export may be needed).");
    assertSource();
    return bitmap;
  };
  if (method === "rustorizer" || method === "unlimited-svg") {
    const target = new AbortController();
    const { signal } = target;
    const onCancel = () => target.abort(context.signal.reason);
    context.signal?.addEventListener("abort", onCancel, { once: true });
    const offTab = useDesignStore.subscribe(state => {
      if (state.activeDocumentId !== activeDocumentId || state.editingNodeId !== editingNodeId) target.abort();
    });
    const offLayer = editor.subscribeRender?.(() => {
      const current = editor.getDoc?.() ?? editor.getDocument?.();
      if (!current?.nodes?.some(node => node.id === source.id)) target.abort();
    }, { documentOnly: true });
    try {
      if (method === "rustorizer") {
        const url = resolveImageUrl();
        const bytes = await imageUrlToBytes(url, signal);
        if (!bytes?.byteLength) throw toolError(TOOL_ERROR.IMAGE_SOURCE_REQUIRED, "Could not read raster image bytes for vectorization.");
        const { vectorizeWithRustorizer } = await import("./rustorizer-layers.js");
        signal.throwIfAborted();
        return await vectorizeWithRustorizer(editor, bytes, args, assertSource, signal, renderedBounds, {
          onProgress: context.onProgress,
          wasmBytes: context.wasmBytes,
        });
      }
      const bitmap = await decode();
      const { vectorizeWithUnlimitedSvg } = await import("./unlimited-svg-layers.js");
      signal.throwIfAborted();
      return await vectorizeWithUnlimitedSvg(editor, bitmap, args, assertSource, signal, renderedBounds);
    } finally {
      offTab();
      offLayer?.();
      context.signal?.removeEventListener("abort", onCancel);
    }
  }
  const bitmap = await decode();
  if (mode === "line") return vectorizeBitmapToLines(editor, bitmap, args, source);
  const traced = traceBitmapToPaths(bitmap, {
    maxColors: Math.max(2, Math.min(16, finiteOrNull(args.colors) ?? 6)),
    minArea: Math.max(1, finiteOrNull(args.minArea) ?? 24)
  });
  const targetWidth = Math.max(1, finiteOrNull(args.width) ?? traced.width);
  const targetHeight = Math.max(1, finiteOrNull(args.height) ?? Math.round(traced.height / traced.width * targetWidth));
  const scaleX = targetWidth / traced.width;
  const scaleY = targetHeight / traced.height;
  const origin = {
    x: finiteOrNull(args.x) ?? Math.round((finiteOrNull(source.x) ?? 0) + (finiteOrNull(source.width) ?? 0) + 40),
    y: finiteOrNull(args.y) ?? finiteOrNull(source.y) ?? 0
  };
  return commitAssetExpansion(editor, () => {
    const ids = [];
    for (const layer of traced.layers) {
      for (const path of layer.paths) {
        const d = transformPathData(path.d, {
          x: origin.x,
          y: origin.y,
          scaleX,
          scaleY
        });
        if (!d) continue;
        const result = editor.addPenNode?.({
          svgD: d,
          fill: layer.color
        });
        if (result?.nodeId) {
          editor.updateNode?.(result.nodeId, {
            name: `Vector ${layer.color}`
          });
          ids.push(result.nodeId);
        }
      }
    }
    if (!ids.length) throw toolError(TOOL_ERROR.VECTOR_EMPTY, traced.warnings.join("; ") || "Nothing to trace.");
    const groupId = groupNodes(editor, ids, args.name ?? "Vectorized image");
    return {
      ok: true,
      layerIds: ids,
      groupId,
      colors: traced.palette,
      paths: ids.length,
      warnings: traced.warnings
    };
  }, "AI: Vectorize image");
}

/** Centerline variant of the local tracer: editable pen strokes, no fills. */
function vectorizeBitmapToLines(editor, bitmap, args, source) {
  const traced = traceBitmapToCenterlines(bitmap, {
    threshold: finiteOrNull(args.threshold) ?? undefined,
    detail: finiteOrNull(args.detail) ?? undefined,
  });
  if (!traced.width || !traced.height) throw toolError(TOOL_ERROR.VECTOR_EMPTY, "The source image is empty.");
  const targetWidth = Math.max(1, finiteOrNull(args.width) ?? traced.width);
  const targetHeight = Math.max(1, finiteOrNull(args.height) ?? Math.round(traced.height / traced.width * targetWidth));
  const scaleX = targetWidth / traced.width;
  const scaleY = targetHeight / traced.height;
  const requestedStrokeWidth = finiteOrNull(args.strokeWidth);
  const origin = {
    x: finiteOrNull(args.x) ?? Math.round((finiteOrNull(source.x) ?? 0) + (finiteOrNull(source.width) ?? 0) + 40),
    y: finiteOrNull(args.y) ?? finiteOrNull(source.y) ?? 0
  };
  return commitAssetExpansion(editor, () => {
    const ids = [];
    for (const path of traced.paths) {
      const d = transformPathData(path.d, {
        x: origin.x,
        y: origin.y,
        scaleX,
        scaleY
      });
      if (!d) continue;
      const strokeWidth = Math.max(0.25, (requestedStrokeWidth ?? path.strokeWidth ?? 1) * Math.sqrt(scaleX * scaleY));
      const result = editor.addPenNode?.({
        svgD: d,
        stroke: traced.color,
        strokeWidth
      });
      if (result?.nodeId) {
        editor.updateNode?.(result.nodeId, {
          name: path.coverage ? `Coverage ${ids.length + 1}` : `Line ${ids.length + 1}`
        });
        ids.push(result.nodeId);
      }
    }
    if (!ids.length) throw toolError(TOOL_ERROR.VECTOR_EMPTY, traced.warnings.join("; ") || "Nothing to trace as lines.");
    const groupId = groupNodes(editor, ids, args.name ?? "Vectorized lines");
    return {
      ok: true,
      mode: "line",
      layerIds: ids,
      groupId,
      color: traced.color,
      paths: ids.length,
      width: targetWidth,
      height: targetHeight,
      warnings: traced.warnings
    };
  }, "AI: Vectorize image as lines");
}

/* ------------------------------------------------------------------ edit_image */

export const EDIT_IMAGE_SCHEMA = Object.freeze({
  type: "function",
  function: {
    name: "edit_image",
    description: "Edit an existing image layer with the configured image provider: remove-background (cutout) or " + "replace-background (prompt describes the new background). Requires agent.imageProviderId / " + "imageModelId and an http(s) or embedded source image. Places the result as a new image layer next to the source.",
    parameters: {
      type: "object",
      properties: {
        operation: {
          type: "string",
          enum: ["remove-background", "replace-background"]
        },
        layerId: {
          type: "string",
          description: "Source image layer."
        },
        prompt: {
          type: "string",
          description: "Required for replace-background; describes the new background."
        },
        name: {
          type: "string"
        }
      },
      required: ["operation", "layerId"]
    }
  }
});
export async function editImage(args = {}, context = {}) {
  const editor = requireEditor(context);
  const assertTarget = assetTargetGuard(editor, context.signal);
  const operation = String(args.operation ?? "");
  if (!["remove-background", "replace-background"].includes(operation)) {
    invalidArgs(TOOL_ERROR.INVALID_ARGS, `Unsupported operation: ${operation}`);
  }
  if (operation === "replace-background" && !String(args.prompt ?? "").trim()) {
    invalidArgs(TOOL_ERROR.INVALID_ARGS, "prompt is required for replace-background.");
  }
  const source = nodeOf(editor, args.layerId);
  if (!source) throw toolError(TOOL_ERROR.NODE_NOT_FOUND, `Unknown layerId: ${args.layerId}`);
  const imageUrl = imageSourceOf(source, editor);
  if (!imageUrl || !/^(?:https?:\/\/|data:image\/[^;]+;base64,)/i.test(imageUrl)) {
    throw toolError(TOOL_ERROR.IMAGE_SOURCE_REQUIRED, "An http(s) image URL or embedded image is required for provider edits.");
  }
  let providerId = getSetting(SETTING.IMAGE_PROVIDER_ID);
  let modelId = getSetting(SETTING.IMAGE_MODEL_ID);
  if (!providerId || !modelId) {
    const localImage = await resolveLocalEngineImageConfig().catch(() => null);
    if (localImage) {
      providerId = localImage.providerId;
      modelId = localImage.modelId;
    }
  }
  if (!providerId || !modelId) throw toolError(TOOL_ERROR.NO_IMAGE_MODEL);
  const prompt = operation === "remove-background" ? "Remove the background completely. Keep only the main subject with clean edges on a transparent background." : String(args.prompt ?? "").trim();
  const result = await runImageJob({
    providerId,
    request: {
      model: modelId,
      prompt,
      images: [imageUrl],
      n: 1,
      output_format: "png",
      background: operation === "remove-background" ? "transparent" : undefined
    },
    signal: context.signal
  });
  const url = result.urls?.[0];
  if (!url) throw toolError(TOOL_ERROR.NO_IMAGE_MODEL, "The provider returned no edited image.");
  assertTarget();
  const patch = {
    x: (finiteOrNull(source.x) ?? 0) + (finiteOrNull(source.width) ?? 0) + 40,
    y: finiteOrNull(source.y) ?? 0,
    ...(finiteOrNull(source.width) ? {
      width: source.width
    } : {}),
    ...(finiteOrNull(source.height) ? {
      height: source.height
    } : {}),
    ...(args.name ? {
      name: args.name
    } : {
      name: `${operation} ${source.name ?? ""}`.trim()
    })
  };
  let node;
  if (editor.prepareImageInsertion && editor.insertPreparedImages) {
    const prepared = await editor.prepareImageInsertion(url);
    assertTarget();
    [node] = editor.insertPreparedImages([{
      prepared,
      patch
    }], "AI: Edit image");
  } else {
    node = await editor.insertImage?.(url);
    if (node?.id) editor.updateNode?.(node.id, patch);
    editor.commitEditorDocument?.({
      message: "AI: Edit image"
    });
  }
  if (!node?.id) throw toolError(TOOL_ERROR.INVALID_ARGS, "Could not place the edited image.");
  return {
    ok: true,
    layerId: node.id,
    operation,
    sourceLayerId: source.id
  };
}

/* ------------------------------------------------------------------ upscale_image */

export const UPSCALE_IMAGE_SCHEMA = Object.freeze({
  type: "function",
  function: {
    name: "upscale_image",
    description:
      "Super-resolve (upscale) an existing image layer 2x or 4x on-device using the local RealESRGAN ONNX model, placing the sharper high-resolution layer next to the source on the canvas.",
    parameters: {
      type: "object",
      properties: {
        layerId: {
          type: "string",
          description: "Source image layer ID to upscale."
        },
        scale: {
          type: "number",
          enum: [2, 4],
          description: "Upscale factor: 2 or 4 (default 2)."
        },
        name: {
          type: "string",
          description: "Optional name for the upscaled layer."
        }
      },
      required: ["layerId"]
    }
  }
});

export async function upscaleImage(args = {}, context = {}) {
  const editor = context.editor ?? requireEditor(context);
  const assertTarget = assetTargetGuard(editor, context.signal);
  const source = nodeOf(editor, args.layerId);
  if (!source) throw toolError(TOOL_ERROR.NODE_NOT_FOUND, `Unknown layerId: ${args.layerId}`);
  const scale = Number(args.scale) === 4 ? 4 : 2;
  const imageUrl = editor.exportNodePng?.(source.id) ?? imageSourceOf(source, editor);
  if (!imageUrl) {
    throw toolError(TOOL_ERROR.IMAGE_SOURCE_REQUIRED, "The layer has no raster source; select an image layer.");
  }
  const { decodeImageSource } = await import("../editor/bitmap_cache.js");
  const bitmap = await decodeImageSource(imageUrl);
  if (!bitmap) {
    throw toolError(TOOL_ERROR.IMAGE_SOURCE_REQUIRED, "Could not decode source image for local upscale.");
  }
  const { runLocalUpscale } = await import("../editor/local_upscale.js");
  const blob = await runLocalUpscale(bitmap, {
    scale,
    shouldStop: () => Boolean(context.signal?.aborted),
  });
  if (!blob) throw toolError(TOOL_ERROR.INVALID_ARGS, "Local upscale failed to produce an image.");
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Could not encode upscaled image."));
    reader.readAsDataURL(blob);
  });
  assertTarget();
  const patch = {
    x: (finiteOrNull(source.x) ?? 0) + (finiteOrNull(source.width) ?? 0) + 40,
    y: finiteOrNull(source.y) ?? 0,
    ...(finiteOrNull(source.width) ? { width: source.width } : {}),
    ...(finiteOrNull(source.height) ? { height: source.height } : {}),
    name: args.name ? String(args.name) : `${source.name ?? "Image"} (${scale}x Upscaled)`,
  };
  let node;
  if (editor.prepareImageInsertion && editor.insertPreparedImages) {
    const prepared = await editor.prepareImageInsertion(dataUrl);
    assertTarget();
    [node] = editor.insertPreparedImages([{ prepared, patch }], `AI: Upscale ${scale}x`);
  } else {
    node = await editor.insertImage?.(dataUrl);
    if (node?.id) editor.updateNode?.(node.id, patch);
    editor.commitEditorDocument?.({ message: `AI: Upscale ${scale}x` });
  }
  if (!node?.id) throw toolError(TOOL_ERROR.INVALID_ARGS, "Could not place the upscaled image.");
  return {
    ok: true,
    layerId: node.id,
    sourceLayerId: source.id,
    scale,
  };
}

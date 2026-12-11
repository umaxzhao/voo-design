/**
 * Shared Unlimited-SVG vector generation pipeline used by both the `generate_vector`
 * agent tool and `<div data-vector-prompt="...">` slots in the HTML design pipeline.
 *
 * Strategy:
 *   1. Render a clean, flat, centered vector-style concept raster on solid #FFFFFF
 *      using the fast local image model (FLUX.2 Klein 4B ~1.6s) or configured image provider.
 *   2. Vectorize the raster with Unlimited-SVG into smooth, layered, editable vector paths.
 *   3. Strip the solid full-canvas #FFFFFF paper backdrop rect so the finished vector
 *      logo/emblem/illustration composites transparently onto any dark or colored layout.
 */

import { NODE_KIND } from "../editor/scene_model.js";
import { nodeAABB, rectsIntersect } from "../editor/scene_geometry_bounds.js";
import { parseSvgWithUiLanguage } from "../editor/editor_svg_import.js";
import { resolveLocalEngineUnlimitedSvgEndpoint } from "../../shared/voo_engine_client.js";
import { localUnlimitedSvgEndpoint } from "../../shared/unlimited-svg-local.js";
import { requestUnlimitedSvg } from "./unlimited-svg-client.js";
import { placeVectorizedNodes } from "./unlimited-svg-layers.js";
import { invalidModelSvg, validateModelSvgTree } from "./unlimited-svg-validate.js";

/** Checks whether Unlimited-SVG (via VOO Local Engine or local vLLM endpoint) is ready without throwing. */
export async function isUnlimitedSvgReady({ fetch: fetchImpl } = {}) {
  try {
    const engine = await resolveLocalEngineUnlimitedSvgEndpoint({ fetch: fetchImpl });
    if (engine?.url) return { ready: true, endpoint: engine };
  } catch {
    // fall through
  }
  try {
    const local = await localUnlimitedSvgEndpoint();
    if (local?.url) return { ready: true, endpoint: local };
  } catch {
    // not configured
  }
  return { ready: false, endpoint: null };
}

/** Builds a crisp flat-vector concept prompt tuned for FLUX.2 -> Unlimited-SVG vectorization. */
export function buildVectorConceptPrompt(prompt) {
  const clean = String(prompt ?? "").replace(/\s+/g, " ").trim();
  return [
    "Flat minimalist vector graphic artwork on a pure solid white #FFFFFF background,",
    "bold crisp clean geometric shapes, sharp silhouette edges, limited 2 to 4 flat solid colors,",
    "centered composition with generous clean white margin,",
    "zero text, zero letters, zero drop shadows, zero gradients, zero photorealistic textures:",
    clean,
  ].join(" ");
}

/** Decodes an image data URL into an RGBA bitmap `{ width, height, data }` suitable for Unlimited-SVG. */
export async function dataUrlToRgbaBitmap(dataUrl, maxDim = 512) {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) return null;
  if (typeof globalThis.Image !== "function" || typeof document === "undefined") return null;
  const img = await new Promise((resolve, reject) => {
    const el = new globalThis.Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Failed to decode vector concept image."));
    el.src = dataUrl;
  });
  const srcW = Math.max(1, img.naturalWidth || img.width || 512);
  const srcH = Math.max(1, img.naturalHeight || img.height || 512);
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const width = Math.max(16, Math.round(srcW * scale));
  const height = Math.max(16, Math.round(srcH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  return { width, height, data: imageData.data };
}

function isNearWhiteHex(color) {
  if (typeof color !== "string") return false;
  const trimmed = color.trim().toLowerCase();
  if (trimmed === "#fff" || trimmed === "#ffffff" || trimmed === "white") return true;
  const m = trimmed.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})(?:[0-9a-f]{2})?$/i);
  if (!m) return false;
  const r = parseInt(m[1], 16);
  const g = parseInt(m[2], 16);
  const b = parseInt(m[3], 16);
  return r >= 238 && g >= 238 && b >= 238;
}

/**
 * Strips full-canvas solid near-white background rectangles emitted by Unlimited-SVG
 * from flat white-paper concept rasters so vector emblems composite transparently on any surface.
 */
export function stripSolidBackdropRect(nodes, viewport) {
  if (!Array.isArray(nodes) || nodes.length < 2 || !viewport) return nodes;
  const vw = Math.max(1, Number(viewport.width) || 1);
  const vh = Math.max(1, Number(viewport.height) || 1);
  const drawings = nodes.filter((n) => n && n.kind !== NODE_KIND.GROUP);
  if (drawings.length < 2) return nodes;

  const droppedIds = new Set();
  for (const node of drawings) {
    if (drawings.length - droppedIds.size <= 1) break;
    const isRectLike = node.kind === NODE_KIND.RECT || node.kind === NODE_KIND.PATH;
    if (!isRectLike) break;
    if (!isNearWhiteHex(node.fill)) break;
    const hasVisibleStroke = node.stroke && node.stroke !== "transparent" && node.stroke !== "none" && (node.strokeWidth ?? 0) > 0;
    if (hasVisibleStroke) break;
    const b = nodeAABB(node);
    const coversCanvas = b.width >= vw * 0.9 && b.height >= vh * 0.9;
    if (!coversCanvas) break;
    droppedIds.add(node.id);
    break;
  }
  if (droppedIds.size === 0) return nodes;
  return nodes.filter((n) => !droppedIds.has(n.id));
}

function sourceViewport(view, box, aspect) {
  if (!view || !box || ![view.x, view.y, view.width, view.height, box.x, box.y, box.width, box.height].every(Number.isFinite)
      || view.width <= 0 || view.height <= 0 || box.width <= 0 || box.height <= 0
      || box.x < 0 || box.y < 0 || box.x + box.width > 1 || box.y + box.height > 1) {
    invalidModelSvg("Invalid model SVG viewport or padding.");
  }
  if (Math.abs(view.width - view.height) > 1 && Math.abs(view.width - view.height * aspect) <= Math.max(1, aspect)) return view;
  return {
    x: view.x + box.x * view.width,
    y: view.y + box.y * view.height,
    width: box.width * view.width,
    height: box.height * view.height,
  };
}

function hasVisibleInk(node, viewport, byId) {
  if (node.kind === NODE_KIND.GROUP || node.maskBase || node.opacity === 0) return false;
  const hasPaint = (value) => value && value !== "transparent" && value !== "none";
  const stroke = hasPaint(node.stroke) ? (node.strokeWidth ?? 0) / 2 : 0;
  if (!stroke && !hasPaint(node.fill)) return false;
  const b = nodeAABB(node);
  let bounds = { x: b.x - stroke, y: b.y - stroke, width: b.width + 2 * stroke, height: b.height + 2 * stroke };
  for (let clip = byId.get(node.clipTo); clip; clip = byId.get(clip.clipTo)) {
    const mask = nodeAABB(clip);
    if (!rectsIntersect(bounds, mask)) return false;
    const x = Math.max(bounds.x, mask.x);
    const y = Math.max(bounds.y, mask.y);
    bounds = {
      x,
      y,
      width: Math.min(bounds.x + bounds.width, mask.x + mask.width) - x,
      height: Math.min(bounds.y + bounds.height, mask.y + mask.height) - y,
    };
  }
  return rectsIntersect(bounds, viewport);
}

/**
 * Vectorizes a concept RGBA bitmap via Unlimited-SVG, removes white paper backdrop,
 * and returns positioned VOO scene nodes ready to insert into a frame or standalone group.
 */
export async function vectorizeConceptBitmap({
  bitmap,
  bounds,
  name = "Vector artwork",
  transparentBackdrop = true,
  maxTokens,
  signal,
  onPartialSvg,
  requestSvg = requestUnlimitedSvg,
} = {}) {
  const response = await requestSvg(bitmap, { signal, onPartialSvg, maxTokens });
  signal?.throwIfAborted?.();
  const { svg, contentBox } = response || {};
  if (typeof svg !== "string" || !svg.length || svg.length > 2 * 1024 * 1024) {
    invalidModelSvg("Empty or oversized model SVG.");
  }
  const warnings = new Set();
  const { nodes: parsedNodes, viewBox } = parseSvgWithUiLanguage(svg, {
    validateTree: (tree) => validateModelSvgTree(tree, warnings),
    preserveNamedGroups: true,
  });
  const aspect = Math.max(0.1, (bounds?.width || 1) / Math.max(1, bounds?.height || 1));
  const viewport = sourceViewport(viewBox, contentBox, aspect);
  const cleanedNodes = transparentBackdrop ? stripSolidBackdropRect(parsedNodes, viewport) : parsedNodes;
  const byId = new Map(cleanedNodes.map((n) => [n.id, n]));
  const retained = new Set();
  function retain(node) {
    if (!node || retained.has(node.id)) return;
    retained.add(node.id);
    retain(byId.get(node.parentId));
    retain(byId.get(node.clipTo));
  }
  const drawings = cleanedNodes.filter((node) => hasVisibleInk(node, viewport, byId));
  if (!drawings.length) invalidModelSvg("No editable vector artwork in Unlimited-SVG output.");
  drawings.forEach(retain);
  const placed = placeVectorizedNodes(
    cleanedNodes.filter((node) => retained.has(node.id)),
    viewport,
    bounds,
    name,
  );
  return {
    ...placed,
    drawings,
    warnings: [...warnings],
    svg,
  };
}

/**
 * Replaces the contents of an existing canvas slot frame with positioned Unlimited-SVG
 * editable vector layers (without committing its own undo entry when inside a batch).
 */
export function mountVectorArtworkIntoSlot(editor, slotId, art) {
  const doc = editor?.getDocument?.() ?? editor?.getDoc?.();
  if (!doc || !Array.isArray(doc.nodes) || !art?.frame || !Array.isArray(art?.nodes)) {
    return { ok: false, layerIds: [] };
  }
  const slotIndex = doc.nodes.findIndex((n) => n?.id === slotId);
  if (slotIndex < 0) return { ok: false, layerIds: [] };

  // Remove any previous fallback children nested under this slot.
  const toRemove = new Set();
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of doc.nodes) {
      if (!n?.id || toRemove.has(n.id)) continue;
      if (n.parentId === slotId || toRemove.has(n.parentId)) {
        toRemove.add(n.id);
        grew = true;
      }
    }
  }

  const wrapperId = art.frame.id;
  const mountedChildren = art.nodes
    .filter((n) => n.id !== wrapperId)
    .map((n) => {
      const isTopChild = n.parentId === wrapperId || !n.parentId;
      return {
        ...n,
        parentId: isTopChild ? slotId : n.parentId,
        ...(isTopChild ? { layoutPosition: "absolute" } : {}),
      };
    });

  const nextNodes = [];
  for (const n of doc.nodes) {
    if (toRemove.has(n.id)) continue;
    if (n.id === slotId) {
      nextNodes.push({
        ...n,
        fill: "transparent",
        fillOpacity: 0,
        stroke: "transparent",
        strokeWidth: 0,
        clipContent: true,
      });
      nextNodes.push(...mountedChildren);
    } else {
      nextNodes.push(n);
    }
  }
  editor.setDoc?.({ ...doc, nodes: nextNodes }, { commit: false });
  editor.requestRender?.();
  return {
    ok: true,
    layerIds: mountedChildren.filter((n) => n.kind !== NODE_KIND.GROUP).map((n) => n.id),
  };
}

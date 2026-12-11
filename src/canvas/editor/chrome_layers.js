import { applyContainerMask } from "./render-container-mask.js";
import { isFrameSelectionBoundary } from "./frame-selection-unit.js";
import { luminanceToAlpha } from "./mask-alpha.js";
// Clipping-mask chains and adjustment-layer backdrop compositing passes.

import {
  DEFAULT_BLEND_MODE,
  NODE_KIND,
  isGroupNode,
  isHiddenByGroup,
  isInsideBooleanGroup,
} from "./scene_model.js";
import { drawNode } from "./render_nodes.js";
import { applyAdjustmentsToCanvas } from "./cpu_adjustments.js";
import { buildToneLut } from "./tone_lut.js";
import { createFrameClipContext } from "./frame-clip-context.js";
import { withFrameClips } from "./render-frame-clips.js";
import { paintedNodeBounds } from "./painted-node-bounds.js";
import { containerPaintNode, containerMaskNode, createContainerOpacityPlan } from "./container-opacity.js";
import { maskBasePaint } from "./mask-base.js";
import { drawIsolatedAdjustment } from "./render-isolated-adjustment.js";
import { cachedClippingChain, rememberClippingChain, clippingResources, sameClippingResources } from "./clipping-chain-cache.js";

// One latest result per immutable document prevents the 90ms selection timer
// from rebuilding document-sized effect planes. Weak document keys release a
// discarded undo/redo snapshot without manual lifecycle work.
const adjustmentLayerCache = new WeakMap();
// Adjustment failures remain visible to the engine/UI without breaking the
// frame. Weak document keys prevent discarded undo snapshots from leaking.
const adjustmentLayerFailures = new WeakMap();

export function adjustmentLayerFailure(doc, nodeId) {
  return adjustmentLayerFailures.get(doc)?.get(nodeId) ?? null;
}

export function clearAdjustmentLayerFailure(doc, nodeId) {
  adjustmentLayerFailures.get(doc)?.delete(nodeId);
}

export function reportAdjustmentLayerFailure(doc, nodeId, error) {
  let failures = adjustmentLayerFailures.get(doc);
  if (!failures) { failures = new Map(); adjustmentLayerFailures.set(doc, failures); }
  if (!failures.has(nodeId)) console.warn("Adjustment layer render failed", error);
  failures.set(nodeId, error instanceof Error ? error.message : String(error));
}

/**
 * Turns straight-alpha RGBA pixels into a luminance mask in place: each
 * pixel's alpha becomes its luminance times its alpha, so white keeps, black
 * and transparent hide. Same weights as SVG's luminanceToAlpha, so the stage
 * and the SVG export of a luminance mask agree.
 *
 * @param {Uint8ClampedArray} data
 */
export { luminanceToAlpha } from "./mask-alpha.js";

// High-zoom source rendering paints plain masks on the same pixel grid as
// the final viewport. Keep the existing whole-mask pass for spatial effects
// which may need pixels outside the visible intersection.
function detailClipSurface(ctx, base, chain) {
  const spatial = node => node.kind === NODE_KIND.ADJUSTMENT || node.layerBlur || node.backgroundBlur ||
    node.shadow?.enabled || Object.values(node.effects ?? {}).some(effect => effect?.enabled || (effect?.type && effect.enabled !== false));
  if (spatial(base) || chain.some(spatial)) return null;
  const t = ctx.getTransform();
  if (!(t.a > 1 && t.d === t.a && t.b === 0 && t.c === 0)) return null;
  const area = paintedNodeBounds(base);
  const x = Math.max(0, Math.floor(area.x * t.a + t.e));
  const y = Math.max(0, Math.floor(area.y * t.d + t.f));
  const right = Math.min(ctx.canvas.width, Math.ceil((area.x + area.width) * t.a + t.e));
  const bottom = Math.min(ctx.canvas.height, Math.ceil((area.y + area.height) * t.d + t.f));
  return { x, y, width: right - x, height: bottom - y, transform: [t.a, 0, 0, t.d, t.e - x, t.f - y] };
}

/**
 * Paints one clipping-mask chain (Photoshop's Alt+⌘G).
 *
 * `startIndex` is the first node whose `clipTo` names `baseId`. Every
 * consecutive node pointing at the same base is drawn into an offscreen
 * canvas around the painted base — each with its own opacity and blend mode, so
 * the chain composites like a stack — and that canvas is then clipped to
 * the base layer's shape (`destination-in` keeps only the pixels inside
 * it) and stamped back onto the page. The base layer itself was already
 * painted by the main loop before the chain started.
 */
export function drawClippingChain(
  ctx,
  doc,
  startIndex,
  baseId,
  {
    hiddenNodeId,
    docVersion,
    canvasWidth,
    canvasHeight,
    fullResolution,
    bitmapOf,
    maskOf,
    gpu,
    bypassAdjustments,
    frameClips = createFrameClipContext(doc.nodes),
    paintNodes = doc.nodes,
    isolatedContainers = new Set(),
    opacityPlan = createContainerOpacityPlan(doc.nodes),
    paintMaskBase = null,
    allowedNodeIds = new Set(paintNodes.map(node => node.id)),
    paintScopeKey = paintNodes === doc.nodes ? "all" : JSON.stringify(paintNodes.map(node => node.id)),
  },
) {
  const rawBase = opacityPlan.nodeOf(baseId);
  const base = rawBase ? containerMaskNode(rawBase, isolatedContainers, opacityPlan) : null;
  if (!base || base.visible === false || isHiddenByGroup(doc, base)) return;

  const chain = [];
  for (let j = startIndex; j < doc.nodes.length; j += 1) {
    const original = doc.nodes[j];
    if (original.clipTo !== baseId) break;
    if (!allowedNodeIds.has(original.id)) continue;
    const member = containerPaintNode(original, isolatedContainers);
    if (member.maskBase || member.id === hiddenNodeId || member.visible === false) continue;
    if (
      (isGroupNode(member) && !isFrameSelectionBoundary(member)) ||
      isHiddenByGroup(doc, member) ||
      isInsideBooleanGroup(doc, member)
    )
      continue;
    chain.push(member);
  }
  if (chain.length === 0) return;

  const cacheKey = `${docVersion}|${startIndex}|${baseId}|${hiddenNodeId ?? ""}|${paintScopeKey}|${JSON.stringify([...isolatedContainers])}|${doc.width}x${doc.height}|${canvasWidth}x${canvasHeight}|${fullResolution ? 1 : 0}`;
  const detail = gpu?.detailSampling ? detailClipSurface(ctx, base, chain) : null;
  if (detail && (detail.width <= 0 || detail.height <= 0)) return;
  const cached = !detail && cachedClippingChain(doc, cacheKey);
  const resources = base.clipTo || detail ? null : clippingResources([base, ...chain], bitmapOf, maskOf);
  if (cached && sameClippingResources(resources, cached.resources)) {
    ctx.drawImage(cached.canvas, cached.x, cached.y);
    return;
  }

  // The chain paints into its own canvas so the base's alpha can clip it
  // without touching what is already on the page.
  const offCanvas = document.createElement("canvas");
  // A free canvas can contain masks at negative or very large coordinates.
  // Allocate around the painted base instead of truncating to document origin.
  const area = paintedNodeBounds(base);
  const originX = Math.floor(area.x), originY = Math.floor(area.y);
  offCanvas.width = detail?.width ?? Math.max(1, Math.ceil(area.x + area.width) - originX);
  offCanvas.height = detail?.height ?? Math.max(1, Math.ceil(area.y + area.height) - originY);
  const offCtx = offCanvas.getContext("2d");
  if (!offCtx) return;
  if (detail) offCtx.setTransform(...detail.transform);
  else offCtx.translate(-originX, -originY);
  for (let memberIndex = 0; memberIndex < chain.length; memberIndex += 1) {
    const member = chain[memberIndex];
    if (member.kind === NODE_KIND.ADJUSTMENT) {
      if (member.adjustments)
        applyAdjustmentsToCanvas(offCanvas, member.adjustments);
      continue;
    }
    withFrameClips(offCtx, frameClips.framesOf(member), () => drawNode(offCtx, member, bitmapOf, maskOf, gpu, bypassAdjustments, {
      docVersion,
      backdropGeneration: `${docVersion}:${startIndex + memberIndex}`,
      outputKey: `${offCanvas.width}x${offCanvas.height}|clip`,
    }));
  }

  // The base's painted shape (its alpha) becomes the chain's mask: render
  // it alone, then clip the chain canvas to it (destination-in on the
  // offscreen canvas only, so the page underneath stays untouched).
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = offCanvas.width;
  maskCanvas.height = offCanvas.height;
  const maskCtx = maskCanvas.getContext("2d");
  if (!maskCtx) return;
  if (detail) maskCtx.setTransform(...detail.transform);
  else maskCtx.translate(-originX, -originY);
  if (base.kind === NODE_KIND.ADJUSTMENT) {
    if (base.adjustments)
      applyAdjustmentsToCanvas(maskCanvas, base.adjustments);
  } else {
    const paintBase = paintMaskBase ?? ((target, maskNode) => drawNode(target, maskNode, bitmapOf, maskOf, gpu, bypassAdjustments, {
      docVersion,
      backdropGeneration: `${docVersion}:mask`,
      outputKey: `${maskCanvas.width}x${maskCanvas.height}|mask`,
    }));
    withFrameClips(maskCtx, frameClips.framesOf(base), () => paintBase(maskCtx, maskBasePaint(base)));
    if (base.maskType === "luminance") {
      const pixels = maskCtx.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
      luminanceToAlpha(pixels.data);
      maskCtx.putImageData(pixels, 0, 0);
    }
    if (base.clipTo) applyContainerMask(maskCtx, base, {
      doc, isolatedContainers, opacityPlan, frameClips, bitmapOf, maskOf, gpu, bypassAdjustments, docVersion, paintMaskBase,
    });
  }
  offCtx.save();
  offCtx.setTransform(1, 0, 0, 1, 0, 0);
  offCtx.globalCompositeOperation = "destination-in";
  offCtx.drawImage(maskCanvas, 0, 0);
  offCtx.restore();

  // Stamp the clipped chain back onto the page as one layer.
  ctx.save();
  if (detail) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(offCanvas, detail.x, detail.y);
    offCanvas.width = maskCanvas.width = 0;
  } else ctx.drawImage(offCanvas, originX, originY);
  ctx.restore();
  if (resources) rememberClippingChain(doc, cacheKey, { canvas: offCanvas, x: originX, y: originY, resources });
}

/**
 * Filters everything rendered on canvas beneath this adjustment layer.
 */
export function drawAdjustmentLayer(
  ctx,
  doc,
  node,
  nodeIndex,
  {
    hiddenNodeId,
    docVersion,
    canvasWidth,
    canvasHeight,
    fullResolution,
    bitmapOf,
    maskOf,
    bypassAdjustments,
    frameClips = createFrameClipContext(doc.nodes),
  },
) {
  try {
    adjustmentLayerFailures.get(doc)?.delete(node.id);
    if (doc.isCanvasRoot) {
      // A free world's backdrop is the actual device-sized composition, not
      // a document-origin bitmap. Reuse the isolated pass so signed positions,
      // earlier adjustments, container alpha and camera windows remain intact.
      drawIsolatedAdjustment(ctx, node, doc, frameClips.framesOf(node), maskOf);
      return;
    }
    const signature = buildToneLut(node.adjustments).signature;
    const cacheKey = `${docVersion}|${nodeIndex}|${doc.width}x${doc.height}|${canvasWidth}x${canvasHeight}|${fullResolution ? 1 : 0}|${signature}|${node.maskId ?? ""}`;
    let layers = adjustmentLayerCache.get(doc);
    const cached = layers?.get(cacheKey);
    if (cached) {
      ctx.save();
      ctx.globalAlpha = typeof node.opacity === "number" ? node.opacity : 1;
      ctx.globalCompositeOperation = node.blendMode ?? DEFAULT_BLEND_MODE;
      ctx.drawImage(cached, 0, 0, doc.width, doc.height);
      ctx.restore();
      return;
    }
    const offCanvas = document.createElement("canvas");
    offCanvas.width = doc.width;
    offCanvas.height = doc.height;
    const offCtx = offCanvas.getContext("2d");
    if (offCtx) {
      // Render the doc backdrop into the offscreen canvas (preserve transparency when unset/transparent)
      if (doc.backgroundColor && doc.backgroundColor !== "transparent") {
        offCtx.fillStyle = doc.backgroundColor;
        offCtx.fillRect(0, 0, doc.width, doc.height);
      }
      // Render all nodes below this adjustment layer
      const nodeIdx = doc.nodes.indexOf(node);
      for (let i = 0; i < nodeIdx; i++) {
        const prev = doc.nodes[i];
        if (
          prev.id === hiddenNodeId ||
          (isGroupNode(prev) && !isFrameSelectionBoundary(prev)) ||
          isHiddenByGroup(doc, prev) ||
          isInsideBooleanGroup(doc, prev) ||
          prev.visible === false
        )
          continue;
        if (prev.kind === NODE_KIND.ADJUSTMENT) {
          if (prev.adjustments)
            applyAdjustmentsToCanvas(offCanvas, prev.adjustments);
          continue;
        }
        withFrameClips(offCtx, frameClips.framesOf(prev), () => drawNode(offCtx, prev, bitmapOf, maskOf, null, bypassAdjustments, {
          docVersion,
          backdropGeneration: `${docVersion}:${i}`,
          outputKey: `${offCanvas.width}x${offCanvas.height}|adjustment`,
        }));
      }
      applyAdjustmentsToCanvas(offCanvas, node.adjustments);
      // A selection-scoped adjustment layer carries a doc-space matte:
      // keep the adjusted backdrop only where the mask is visible, so
      // everything outside the selection shows the page as it was.
      const adjustmentMask = node.maskId ? maskOf?.(node) : null;
      if (adjustmentMask) {
        offCtx.save();
        offCtx.globalCompositeOperation = "destination-in";
        offCtx.drawImage(
          adjustmentMask,
          0,
          0,
          offCanvas.width,
          offCanvas.height,
        );
        offCtx.restore();
      }
      ctx.save();
      ctx.globalAlpha = typeof node.opacity === "number" ? node.opacity : 1;
      ctx.globalCompositeOperation = node.blendMode ?? DEFAULT_BLEND_MODE;
      ctx.drawImage(offCanvas, 0, 0, doc.width, doc.height);
      ctx.restore();
      if (!layers) {
        layers = new Map();
        adjustmentLayerCache.set(doc, layers);
      }
      layers.clear();
      layers.set(cacheKey, offCanvas);
    }
  } catch (err) {
    reportAdjustmentLayerFailure(doc, node.id, err);
  }
}

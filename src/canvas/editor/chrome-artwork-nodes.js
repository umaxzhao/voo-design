import { isFrameSelectionBoundary } from "./frame-selection-unit.js";
import { applyContainerMask } from "./render-container-mask.js";
import { NODE_KIND, isGroupNode, isHiddenByGroup, isInsideBooleanGroup } from "./scene_model.js";
import { isBoxOffscreen, nodeVisualAABB } from "./viewport_culling.js";
import { drawNode } from "./render_nodes.js";
import { clearAdjustmentLayerFailure, drawAdjustmentLayer, drawClippingChain, reportAdjustmentLayerFailure } from "./chrome_layers.js";
import { createFrameClipContext } from "./frame-clip-context.js";
import { createFrameClipRun } from "./render-frame-clips.js";
import { createContainerOpacityPlan, containerPaintNode } from "./container-opacity.js";
import { drawContainerOpacity } from "./render-container-opacity.js";
import { drawIsolatedStyle } from "./render-isolated-style.js";
import { isCustomBlendMode } from "./blend_math.js";
import { drawIsolatedAdjustment } from "./render-isolated-adjustment.js";

const artworkPlanCache = new WeakMap();

function getCachedArtworkPlan(nodes) {
  let cached = artworkPlanCache.get(nodes);
  if (!cached) {
    cached = {
      clips: createFrameClipContext(nodes),
      opacityPlan: createContainerOpacityPlan(nodes),
      allowedNodeIds: new Set(nodes.map((node) => node.id)),
    };
    artworkPlanCache.set(nodes, cached);
  }
  return cached;
}

/** Opaque scenes stay flat; isolated subtrees preserve their member paint order. */
export function drawArtworkNodes(ctx, options) {
  const {
    doc,
    paintNodeIds,
    hiddenNodeId,
    visibleSet,
    culledIds,
    visibleRect,
    docVersion,
    fullResolution,
    bitmapOf,
    maskOf,
    gpu,
    bypassAdjustments,
    selectionTransformBox,
    videoFrameOf,
    model3dFrameOf = null,
    stageCache,
    paintNodes = doc.nodes,
    isolatedContainers = new Set(),
  } = options;
  const isFullDocNodes = paintNodes === doc.nodes && isolatedContainers.size === 0;
  const cached = isFullDocNodes ? getCachedArtworkPlan(doc.nodes) : null;
  const canvas = ctx.canvas;
  const clips = options.frameClips ?? (cached ? cached.clips : createFrameClipContext(doc.nodes));
  const opacityPlan = cached ? cached.opacityPlan : (options.opacityPlan ?? createContainerOpacityPlan(doc.nodes));
  const entries = opacityPlan.entries(paintNodes, isolatedContainers);
  const allowedNodeIds = cached ? cached.allowedNodeIds : new Set(paintNodes.map((node) => node.id));
  const paintScopeKey = isFullDocNodes ? "all" : (paintNodes.length < 50 ? JSON.stringify(paintNodes.map((node) => node.id)) : "subset");
  // A mask base can be a whole Frame or Group. Its subtree is the mask alpha,
  // so paint it through the same artwork pipeline instead of the leaf-only
  // drawNode path, which would paint nothing for a plain Group.
  const maskPaintDepth = options.maskPaintDepth ?? 0;
  const paintMaskBase = (target, base) => {
    if (!isGroupNode(base) || maskPaintDepth >= 3) {
      drawNode(target, base, bitmapOf, maskOf, gpu, bypassAdjustments, {
        docVersion,
        outputKey: `${target.canvas.width}x${target.canvas.height}|mask-base`,
      });
      return;
    }
    const ids = new Set([base.id]);
    for (const node of doc.nodes) if (node.parentId && ids.has(node.parentId)) ids.add(node.id);
    const raw = opacityPlan.nodeOf(base.id) ?? base;
    // The owning mask applies the base's own clipTo after this paint; keeping
    // it here too would composite the same mask twice.
    const capture = raw.clipTo ? { ...raw, clipTo: null } : raw;
    const rawOpacity = raw.opacity ?? 1;
    const ratio = rawOpacity > 0 ? (base.opacity ?? 1) / rawOpacity : 1;
    target.save();
    if (ratio !== 1) target.globalAlpha *= ratio;
    try {
      drawArtworkNodes(target, {
        doc,
        paintNodes: doc.nodes.map((node) => (node.id === base.id ? capture : node)).filter((node) => ids.has(node.id)),
        hiddenNodeId: null,
        docVersion,
        fullResolution,
        bitmapOf,
        maskOf,
        gpu,
        bypassAdjustments,
        frameClips: clips,
        opacityPlan,
        isolatedContainers: new Set(),
        videoFrameOf,
        model3dFrameOf,
        deferPageClip: options.deferPageClip,
        maskPaintDepth: maskPaintDepth + 1,
        captureMaskBaseId: base.id,
      });
    } finally {
      target.restore();
    }
  };
  const clipRun = createFrameClipRun(ctx);
  try {
    for (let position = 0; position < entries.length; position += 1) {
      const entry = entries[position];
      if (entry.container) {
        if (entry.container.maskBase && entry.container.id !== options.captureMaskBaseId) continue;
        const blur = entry.container.layerBlur > 0;
        const outerFrames = blur ? clips.framesOf(entry.container) : [];
        clipRun.use(outerFrames);
        // Clip the completed blur to ancestor frames. Its own frame still clips
        // its children inside the filter, so its silhouette can form a halo.
        const innerClips = outerFrames.length ? {
          framesOf: node => clips.framesOf(node).filter(frame => !outerFrames.includes(frame)),
        } : clips;
        const isolated = new Set([...isolatedContainers, entry.container.id]);
        drawContainerOpacity(ctx, entry.container, (target) => {
          drawArtworkNodes(target, {
            doc, paintNodeIds, hiddenNodeId, visibleSet: blur ? null : visibleSet, culledIds: blur ? null : culledIds, visibleRect, docVersion,
            fullResolution, bitmapOf, maskOf, gpu, bypassAdjustments, selectionTransformBox,
            videoFrameOf, model3dFrameOf, stageCache: null, paintNodes: entry.nodes,
            isolatedContainers: isolated, opacityPlan, frameClips: innerClips,
            deferPageClip: options.deferPageClip || blur,
          });
        }, options.deferPageClip ? null : doc, entry.container.clipTo ? target => applyContainerMask(target, entry.container, {
          doc, isolatedContainers: isolated, opacityPlan, frameClips: clips,
          bitmapOf, maskOf, gpu, bypassAdjustments, docVersion, paintMaskBase,
        }) : null);
        continue;
      }
      const node = containerPaintNode(entry.node, isolatedContainers);
      const i = opacityPlan.positionOf(entry.node);
      if (paintNodeIds && !paintNodeIds.has(node.id)) continue;
      if (node.id === hiddenNodeId) continue;
      if (visibleSet && !visibleSet.has(node.id)) continue;
      if (
        !visibleSet &&
        culledIds?.has(node.id) &&
        isBoxOffscreen(nodeVisualAABB(node), visibleRect)
      )
        continue;
      // A hidden folder hides everything inside it, and the folder row itself
      // is chrome — it never paints.
      // A child inside a boolean group is painted composited by the boolean group itself.
      if (
        (isGroupNode(node) && !isFrameSelectionBoundary(node)) ||
        isHiddenByGroup(doc, node) ||
        isInsideBooleanGroup(doc, node)
      )
        continue;
      // A mask base only clips the layers above it (Figma masks): it paints nothing
      // itself, and its shape becomes the alpha of its clipping chain below.
      if (node.maskBase && node.id !== options.captureMaskBaseId) continue;
      // A clipped layer is painted as part of its clipping chain: the chain is
      // collected below and drawn in one pass, so the loop skips every member.
      if (node.clipTo) {
        clipRun.use([]);
        drawClippingChain(ctx, doc, i, node.clipTo, {
          opacityPlan, allowedNodeIds, paintScopeKey,
          hiddenNodeId,
          frameClips: clips,
          paintNodes,
          isolatedContainers,
          docVersion,
          canvasWidth: canvas.width,
          canvasHeight: canvas.height,
          fullResolution,
          bitmapOf,
          maskOf,
          gpu,
          bypassAdjustments,
          paintMaskBase,
        });
        // Advance past every layer in the chain.
        while (position + 1 < entries.length && entries[position + 1].node?.clipTo === node.clipTo) {
          position += 1;
        }
        continue;
      }
      if (node.kind === NODE_KIND.ADJUSTMENT) {
        if (bypassAdjustments || !node.adjustments || node.visible === false)
          continue;
        if (isolatedContainers.size) {
          clipRun.use([]);
          try {
            drawIsolatedAdjustment(ctx, node, doc, clips.framesOf(node), maskOf);
            clearAdjustmentLayerFailure(doc, node.id);
          }
          catch (error) { reportAdjustmentLayerFailure(doc, node.id, error); }
          continue;
        }
        clipRun.use(clips.framesOf(node));
        drawAdjustmentLayer(ctx, doc, node, i, {
          hiddenNodeId,
          frameClips: clips,
          paintNodes,
          isolatedContainers,
          docVersion,
          canvasWidth: canvas.width,
          canvasHeight: canvas.height,
          fullResolution,
          bitmapOf,
          maskOf,
          bypassAdjustments,
        });
        continue;
      }
      const renderState = {
        docVersion,
        // Nodes are painted bottom-up. The revision plus their position makes a
        // custom blend tile depend on exactly the backdrop generation beneath it.
        backdropGeneration: `${docVersion}:${i}`,
        outputKey: `${canvas.width}x${canvas.height}|${fullResolution ? 1 : 0}`,
        selectionTransform: selectionTransformBox,
        videoFrameOf,
        model3dFrameOf,
      };
      const frames = clips.framesOf(node);
      clipRun.use(frames);
      // A clipped adjustment changes the painted base, including its soft alpha,
      // before compositing it over lower siblings. A stencil base paints nothing.
      let end = position;
      while (entries[end + 1]?.node?.kind === NODE_KIND.ADJUSTMENT &&
        entries[end + 1].node.clipTo === node.id) end++;
      if (end > position) {
        const adjustments = entries.slice(position + 1, end + 1).map(item => item.node)
          .filter(adj => adj.visible !== false && adj.id !== hiddenNodeId && !isHiddenByGroup(doc, adj));
        position = end;
        if (!bypassAdjustments && adjustments.length) {
          const paintAdjustedBase = target => {
            drawNode(target, { ...node, opacity: 1, blendMode: "source-over" }, bitmapOf, maskOf, gpu, false, renderState);
            for (const adj of adjustments) drawIsolatedAdjustment(target, adj, doc, clips.framesOf(adj), maskOf);
          };
          if (isCustomBlendMode(node.blendMode)) {
            drawContainerOpacity(ctx, { ...node, kind: "group" }, paintAdjustedBase, doc);
          } else {
            drawIsolatedStyle(ctx, node, paintAdjustedBase);
          }
          continue;
        }
      }
      const paintNode = (target) =>
        drawNode(target, node, bitmapOf, maskOf, gpu, bypassAdjustments, renderState);
      // A parent's clip can change without replacing the child object. Its
      // cached bitmap key must not retain pixels from a different ancestor.
      if (frames.length || !stageCache?.paint(ctx, node, paintNode)) paintNode(ctx);
    }
  } finally { clipRun.close(); }
}

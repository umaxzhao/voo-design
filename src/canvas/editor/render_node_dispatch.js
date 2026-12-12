// Top-level per-node render dispatch, layer effects stack execution, and blend mode orchestration.

import {
  DEFAULT_BLEND_MODE,
  NODE_KIND,
} from "./scene_model.js";
import { isFrameSelectionBoundary } from "./frame-selection-unit.js";
import { isCustomBlendMode } from "./blend_math.js";
import {
  paintShadowBehind,
  drawBevelOverlay,
  drawColorOverlay,
  drawGradientOverlayEffect,
  drawInnerGlowOverlay,
  drawInnerShadowOverlay,
  drawSatinOverlay,
  drawStrokeOverlay,
} from "./node_effects.js";
import { drawDeformedSurface, drawImageNode } from "./render_image_node.js";
import { readNodeTransform } from "./scene_state_contract.js";
import { drawVideoNode } from "./render_video_node.js";
import { drawModel3dNode } from "./render_model3d_node.js";
import { isImagePaint, drawRectNode, drawEllipseNode } from "./render_basic_shapes.js";
import { drawPathNode } from "./render_path_node.js";
import { drawPenNode } from "./render_pen_node.js";
import { drawBooleanNode } from "./render_boolean_node.js";
import { drawTextNode } from "./render_text_node.js";
import {
  applyNodeTransform,
  drawCustomBlendNode,
} from "./render_custom_blend.js";
import {
  deviceScaleOf,
  drawBackgroundBlur,
  drawNoiseOverlay,
  drawGlassOverlay,
} from "./render_figma_effects.js";
import { additionalStrokePaints, primaryStrokePaint } from "./stroke-paint-passes.js";
import { needsStyleIsolation, drawIsolatedStyle, isolatedStyleNode, backdropStyleNode } from "./render-isolated-style.js";
import { imagePaintMatrix } from "./image-paint-layout.js";
import { effectSourceGeneration } from "./effect-source.js";

export function drawNode(
  ctx,
  node,
  bitmapOf,
  maskOf,
  gpu,
  bypassAdjustments,
  renderState = null,
) {
  if (!node.visible) return;
  if (needsStyleIsolation(node, renderState)) {
    drawIsolatedStyle(ctx, node, context => drawNode(context,
      isolatedStyleNode(node, effectSourceGeneration(node, bitmapOf, maskOf, gpu?.renderer), Boolean(gpu?.fullResolution), Boolean(bypassAdjustments)), bitmapOf, maskOf, gpu,
      bypassAdjustments, { ...renderState, isolatedStyle: true }));
    return;
  }
  if (!renderState?.isolatedStyle && (node.backgroundBlur > 0 || node.effects?.glass?.enabled)) {
    node = backdropStyleNode(node, effectSourceGeneration(node, bitmapOf, maskOf, gpu?.renderer),
      Boolean(gpu?.fullResolution), Boolean(bypassAdjustments));
  }
  const effects = node.effects;
  // Every shadow is painted; the singular fields stay for older documents.
  const dropShadows = (effects?.shadows?.length ? effects.shadows
    : (effects?.shadow ? [effects.shadow] : [])).filter(Boolean);
  const innerShadows = (effects?.innerShadows?.length ? effects.innerShadows
    : (effects?.innerShadow ? [effects.innerShadow] : [])).filter(Boolean);
  const hasShadow = dropShadows.some((shadow) => shadow.enabled);
  const hasGlow = Boolean(effects?.glow?.enabled);
  const hasInnerShadow = innerShadows.some((shadow) => shadow.enabled);
  const hasInnerGlow = Boolean(effects?.innerGlow?.enabled);
  const hasSatin = Boolean(effects?.satin?.enabled);
  const hasGradientOverlay = Boolean(effects?.gradientOverlay?.enabled);
  const hasBevel = Boolean(effects?.bevel?.enabled);
  const hasFill = Boolean(effects?.fill?.enabled);
  const hasStroke = Boolean(effects?.stroke?.enabled);
  // The effect raster cache is keyed by the immutable node, so only resource
  // changes the node cannot show (mask/image/font) need a generation token.
  const effectGeneration = hasInnerShadow || hasInnerGlow || hasSatin || hasStroke
    ? effectSourceGeneration(node, bitmapOf, maskOf, gpu?.renderer)
    : undefined;

  const paintOne = (targetCtx, node) => {
    if (node.fillHidden) node = { ...node, fillOpacity: 0 };
    node = primaryStrokePaint(node);
    // A native image stroke paints through a pattern, exactly like an image fill.
    if (!node.strokeHidden) {
      const strokeSource = isImagePaint(node.stroke)
        ? { ...node, imageId: undefined, src: node.stroke }
        : node.strokeImageId && node.stroke === "transparent"
          ? { ...node, imageId: node.strokeImageId }
          : null;
      const strokeBitmap = strokeSource ? bitmapOf(strokeSource) : null;
      if (strokeBitmap) {
        const pattern = targetCtx.createPattern(strokeBitmap,
          node.strokeImageScaleMode === "tile" ? "repeat" : "no-repeat");
        if (pattern) {
          pattern.setTransform(new DOMMatrix(imagePaintMatrix({ ...node,
            imageTransform: node.strokeImageTransform,
            imageScaleMode: node.strokeImageScaleMode,
            imageRotation: node.strokeImageRotation },
          strokeBitmap.naturalWidth ?? strokeBitmap.width,
          strokeBitmap.naturalHeight ?? strokeBitmap.height)));
          node = { ...node, stroke: pattern };
        }
      }
    }
    const imageFill = isImagePaint(node.fill);
    if (imageFill || (node.imageId && node.kind !== NODE_KIND.IMAGE && node.fill === "transparent")) {
      const bitmap = bitmapOf(imageFill ? { ...node, imageId: undefined, src: node.fill } : node);
      if (!bitmap) return;
      if (node.kind === NODE_KIND.IMAGE) {
        node = { ...node, src: imageFill ? node.fill : node.src };
      } else {
        const mode = node.imageScaleMode ?? "fill";
        const pattern = targetCtx.createPattern(
          bitmap,
          mode === "tile" ? "repeat" : "no-repeat",
        );
        if (!pattern) return;
        const bitmapWidth = bitmap.naturalWidth ?? bitmap.width;
        const bitmapHeight = bitmap.naturalHeight ?? bitmap.height;
        pattern.setTransform(new DOMMatrix(imagePaintMatrix(node, bitmapWidth, bitmapHeight)));
        node = { ...node, fill: pattern, opacity: (node.opacity ?? 1) * (node.fillOpacity ?? 1), fillOpacity: 1 };
      }
    }
    targetCtx.globalAlpha = node.opacity ?? 1;
    switch (node.kind) {
      case NODE_KIND.IMAGE:
        if (node.fillHidden) {
          drawRectNode(targetCtx, { ...node, fill: "transparent" });
          break;
        }
        drawImageNode(
          targetCtx,
          node,
          bitmapOf(imageFill ? { ...node, imageId: undefined, src: node.fill } : node),
          maskOf?.(node),
          gpu,
          bypassAdjustments,
          renderState,
        );
        break;
      case NODE_KIND.VIDEO:
        drawVideoNode(targetCtx, node, renderState?.videoFrameOf?.(node));
        break;
      case NODE_KIND.MODEL_3D:
        drawModel3dNode(targetCtx, node, renderState?.model3dFrameOf?.(node));
        break;
      case NODE_KIND.RECT:
        drawRectNode(targetCtx, node);
        break;
      case NODE_KIND.ELLIPSE:
        drawEllipseNode(targetCtx, node);
        break;
      case NODE_KIND.PATH:
        if (node.pen === true) drawPenNode(targetCtx, node);
        else drawPathNode(targetCtx, node, renderState);
        break;
      case NODE_KIND.BOOLEAN:
        drawBooleanNode(targetCtx, node, renderState);
        break;
      case NODE_KIND.TEXT:
        drawTextNode(targetCtx, node);
        break;
      case NODE_KIND.GROUP:
        // A frame nested inside another frame is a group node, but unlike a
        // plain folder it paints its own fill, stroke and radius.
        if (isFrameSelectionBoundary(node)) drawRectNode(targetCtx, node);
        break;
      case "frame":
        drawRectNode(targetCtx, node);
        break;
      default:
        break;
    }
  };

  const paintRawBody = (targetCtx = ctx) => {
    const paints = Array.isArray(node.fills) ? node.fills : null;
    if (!paints) {
      targetCtx.save();
      targetCtx.globalCompositeOperation = node.fillBlendMode && node.fillBlendMode !== "source-over"
        ? node.fillBlendMode : targetCtx.globalCompositeOperation;
      paintOne(targetCtx, node);
      targetCtx.restore();
    } else {
      for (const paint of paints) {
      if (paint.visible === false) continue;
      targetCtx.save();
      targetCtx.globalCompositeOperation = paint.blendMode ?? "source-over";
      const painted = { ...node, fill: paint.fill, fillOpacity: paint.opacity ?? 1,
        fillHidden: false, strokeHidden: true,
        // A colour or gradient keeps its own pixels. Only a picture fill, or a
        // fill with no colour of its own, may use the node's image.
        imageId: paint.imageId || (!paint.fill || paint.fill === "transparent" ? node.imageId : undefined),
        imageScaleMode: paint.imageScaleMode ?? node.imageScaleMode,
        // Each fill owns its sampling; a cover fill must not inherit another crop.
        imageTransform: paint.imageTransform,
        imageRotation: paint.imageRotation,
        imageTileScale: paint.imageTileScale };

      paintOne(targetCtx, painted);
      targetCtx.restore();
      }
      if (node.strokeWidth > 0) paintOne(targetCtx, { ...node, fillHidden: true, fillOpacity: 0 });
    }
    // Additional strokes (Figma-style stroke list): the primary stroke above
    // stays the legacy field, extras are painted over it.
    for (const strokeNode of additionalStrokePaints(node)) paintOne(targetCtx, strokeNode);
  };

  const layerMask =
    node.maskId && node.kind !== NODE_KIND.IMAGE ? maskOf?.(node) : null;
  const deformTransform =
    node.kind !== NODE_KIND.IMAGE
      ? readNodeTransform(node, { ignoreIdentity: true })
      : null;
  const hasDeform = Boolean(deformTransform && deformTransform.kind !== "none");

  const paintBody = (targetCtx = ctx) => {
    if ((!layerMask && !hasDeform) || !(node.width > 0) || !(node.height > 0)) {
      paintRawBody(targetCtx);
      return;
    }
    const pad = hasDeform ? 0 : Math.ceil((node.strokeWidth || 0) / 2);
    const scale = Math.max(1, Math.min(4, deviceScaleOf(targetCtx) || 1));
    const boxW = node.width + pad * 2;
    const boxH = node.height + pad * 2;
    const offCanvas = document.createElement("canvas");
    offCanvas.width = Math.max(1, Math.ceil(boxW * scale));
    offCanvas.height = Math.max(1, Math.ceil(boxH * scale));
    const offCtx = offCanvas.getContext("2d");
    if (!offCtx) {
      paintRawBody(targetCtx);
      return;
    }
    offCtx.save();
    offCtx.scale(scale, scale);
    offCtx.translate(-(node.x - pad), -(node.y - pad));
    paintRawBody(offCtx);
    if (layerMask) {
      const mDx = node.maskBox?.dx ?? 0;
      const mDy = node.maskBox?.dy ?? 0;
      const mX = node.x + mDx;
      const mY = node.y + mDy;
      const mW = node.maskBox?.width ?? node.width;
      const mH = node.maskBox?.height ?? node.height;
      const boxMatchesNode =
        mDx === 0 && mDy === 0 && mW === node.width && mH === node.height;
      offCtx.globalCompositeOperation = "destination-in";
      offCtx.globalAlpha = 1;
      if (boxMatchesNode) {
        offCtx.drawImage(layerMask, node.x, node.y, node.width, node.height);
      } else {
        const maskPass = document.createElement("canvas");
        maskPass.width = offCanvas.width;
        maskPass.height = offCanvas.height;
        const maskPassCtx = maskPass.getContext("2d");
        if (maskPassCtx) {
          maskPassCtx.save();
          maskPassCtx.scale(scale, scale);
          maskPassCtx.translate(-(node.x - pad), -(node.y - pad));
          // Keep areas outside the stationary mask box opaque so dragging
          // vector anchors outward does not hit an invisible clip wall.
          maskPassCtx.fillStyle = "#ffffff";
          maskPassCtx.fillRect(node.x - pad, node.y - pad, boxW, boxH);
          maskPassCtx.clearRect(mX, mY, mW, mH);
          maskPassCtx.drawImage(layerMask, mX, mY, mW, mH);
          maskPassCtx.restore();
          offCtx.drawImage(maskPass, node.x - pad, node.y - pad, boxW, boxH);
        } else {
          offCtx.drawImage(layerMask, mX, mY, mW, mH);
        }
      }
    }
    offCtx.restore();
    if (hasDeform && drawDeformedSurface(targetCtx, offCanvas, node)) {
      return;
    }
    targetCtx.drawImage(offCanvas, node.x - pad, node.y - pad, boxW, boxH);
  };

  ctx.save();
  // A PSD-only blend mode (dissolve, linear burn, …) has no canvas GCO
  // equivalent: the node composites per-pixel through blend_math.js. The
  // offscreen pass applies its own transform, so nothing below runs for it.
  if (isCustomBlendMode(node.blendMode)) {
    drawCustomBlendNode(ctx, node, paintBody, renderState);
    ctx.restore();
    return;
  }
  // Blend modes composite against everything already painted — the page
  // backdrop included — and the save/restore pair keeps them per-node.
  ctx.globalCompositeOperation = node.blendMode ?? DEFAULT_BLEND_MODE;
  applyNodeTransform(ctx, node);

  // Background blur reads what is already painted under the node, so it runs
  // before the node paints. Layer blur filters everything this node draws.
  const glassBlur = effects?.glass?.enabled ? effects.glass.blur ?? 0 : 0;
  const backdropBlur = Math.max(node.backgroundBlur ?? 0, glassBlur);
  if (backdropBlur > 0) drawBackgroundBlur(ctx, node, backdropBlur);
  if (node.layerBlur > 0) {
    ctx.filter = `blur(${node.layerBlur * deviceScaleOf(ctx)}px)`;
  }

  // Shadow and glow paint behind the body, each as its own silhouette pass;
  // the body then paints clean on top with the node's blend mode.
  // The shadow is part of the layer but sits beneath it, so it composites
  // normally; the layer's blend mode applies to the body alone. Multiplying the
  // silhouette too turned a multiply layer's shadow into a black box.
  if (hasShadow || hasGlow) {
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    // Under a non-normal blend mode the body multiplies (or screens, …) with
    // whatever lies beneath it, so a shadow under the body would tint the body.
    // Figma shows a drop shadow only outside the shape, so it is knocked out
    // of the box here.
    if (hasShadow && node.blendMode && node.blendMode !== "source-over") {
      const knockout = new Path2D();
      knockout.rect(node.x - 1e6, node.y - 1e6, 2e6, 2e6);
      knockout.rect(node.x, node.y, node.width, node.height);
      ctx.clip(knockout, "evenodd");
    }
    if (hasShadow) {
      for (const shadow of dropShadows) {
        if (shadow.enabled) paintShadowBehind(ctx, node, shadow, paintBody);
      }
    }
    if (hasGlow && effects.glow) {
      paintShadowBehind(ctx, node, effects.glow, paintBody);
    }
    ctx.restore();
  }
  if (hasShadow || hasGlow) {
    ctx.save();
    ctx.globalCompositeOperation = node.blendMode ?? DEFAULT_BLEND_MODE;
    paintBody();
    ctx.restore();
  } else {
    paintBody();
  }

  if (hasInnerShadow) {
    // The inner shadow and inner glow sit under the colour overlay in
    // Photoshop's layer-style stack (bevel, stroke, inner shadow, inner
    // glow, satin, colour overlay, …). Every inner shadow is drawn.
    for (const inner of innerShadows) {
      if (inner.enabled) drawInnerShadowOverlay(ctx, node, inner, paintBody, effectGeneration);
    }
  }
  if (hasInnerGlow && effects.innerGlow) {
    drawInnerGlowOverlay(ctx, node, effects.innerGlow, paintBody, effectGeneration);
  }
  if (hasSatin && effects.satin) {
    drawSatinOverlay(ctx, node, effects.satin, paintBody, effectGeneration);
  }
  if (effects?.glass?.enabled) {
    drawGlassOverlay(ctx, node, effects.glass);
  }
  if (hasGradientOverlay && effects.gradientOverlay) {
    drawGradientOverlayEffect(ctx, node, effects.gradientOverlay);
  }
  if (hasFill && effects.fill) {
    // Colour overlay re-tints the body through its own alpha, keeping the
    // silhouette; painted after the body, before the bevel rim.
    drawColorOverlay(ctx, node, effects.fill);
  }
  if (hasStroke && effects.stroke) {
    // The stroke rings the silhouette on top of the body; the top of
    // Photoshop's layer-style stack sits the bevel above it, so the bevel
    // draws last.
    drawStrokeOverlay(ctx, node, effects.stroke, paintBody, effectGeneration);
  }
  if (hasBevel && effects.bevel) {
    drawBevelOverlay(ctx, node, effects.bevel, paintBody);
  }
  if (effects?.texture?.enabled) {
    drawNoiseOverlay(ctx, node, {
      ...effects.texture,
      blendMode: effects.texture.blendMode ?? "overlay",
    });
  }
  if (node.noise?.opacity > 0) {
    drawNoiseOverlay(ctx, node, node.noise);
  }
  ctx.restore();
}

import { containerOpacity, containerBlendMode } from "./container-opacity.js";
import { deviceScaleOf } from "./render_figma_effects.js";
import { effectivePage } from "./scene_model.js";
import { isCustomBlendMode } from "./blend_math.js";
import { compositeCustomBlend } from "./render_custom_blend.js";
import { withFrameClips } from "./render-frame-clips.js";
import { unionRect } from "./dirty_rect.js";
import { paintedNodeBounds } from "./painted-node-bounds.js";
import { nodeAABB } from "./scene_geometry_bounds.js";
import { penAnchorsBounds } from "./scene_model_paths.js";

const boundedPaintNodes = new WeakMap();
const boundedKinds = new Set(["rect", "ellipse", "image", "path", "group"]);

export function boundedNodePaint(node) {
  if (boundedPaintNodes.has(node)) return boundedPaintNodes.get(node);
  let bounds = null;
  if (boundedKinds.has(node.kind) && (node.kind !== "path" || node.pen) &&
      !(node.layerBlur || node.backgroundBlur || node.arrow || node.warpMesh ||
        node.perspectiveQuad || node.perspectiveCorners || node.puppetPins?.length ||
        node.shadow?.enabled || Object.values(node.effects ?? {}).some(effect => effect?.enabled)) &&
      containerBlendMode(node) === "source-over" &&
      (node.kind !== "group" || !node.clipTo)) {
    bounds = paintedNodeBounds(node);
    if (node.pen && node.points?.length) {
      const local = penAnchorsBounds(node.points, 0);
      const sx = node.baseWidth ? node.width / node.baseWidth : 1;
      const sy = node.baseHeight ? node.height / node.baseHeight : 1;
      const pad = 2 + (node.strokeWidth || 0) * Math.max(2, node.strokeMiterLimit ?? 4);
      bounds = unionRect(bounds, nodeAABB({ ...node, effectiveLocal: {
        x: Math.min(local.x * sx, (local.x + local.width) * sx) - pad,
        y: Math.min(local.y * sy, (local.y + local.height) * sy) - pad,
        width: local.width * Math.abs(sx) + pad * 2,
        height: local.height * Math.abs(sy) + pad * 2,
      } }));
    }
  }
  boundedPaintNodes.set(node, bounds);
  return bounds;
}

function compositeCustomContainer(ctx, layer, target, opacity, mode) {
  const { width, height } = layer;
  const backdrop = ctx.getImageData(0, 0, width, height);
  const source = target.getImageData(0, 0, width, height);
  for (let i = 3; i < source.data.length; i += 4) source.data[i] *= opacity * ctx.globalAlpha;
  compositeCustomBlend(backdrop, source, mode, width);
  target.putImageData(backdrop, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "copy";
  ctx.drawImage(layer, 0, 0);
}

/** Include offscreen source pixels before filtering. Downsampling broad kernels
 * keeps their temporary margin bounded under zoom without truncating the halo. */
function paintBlurredContainer(target, radius, paint) {
  const world = target.getTransform();
  const sigma = radius * deviceScaleOf(target);
  const scale = Math.min(1, 32 / sigma);
  const padding = Math.ceil(3 * sigma * scale);
  const { width, height } = target.canvas;
  const source = document.createElement("canvas");
  source.width = Math.ceil(width * scale) + 2 * padding;
  source.height = Math.ceil(height * scale) + 2 * padding;
  try {
    const inner = source.getContext("2d");
    inner.setTransform(scale, 0, 0, scale, padding, padding);
    inner.transform(world.a, world.b, world.c, world.d, world.e, world.f);
    paint(inner);
    inner.setTransform(1, 0, 0, 1, 0, 0);
    inner.globalCompositeOperation = "copy";
    inner.filter = `blur(${sigma * scale}px)`;
    inner.drawImage(source, 0, 0);
    target.save();
    try {
      target.setTransform(1, 0, 0, 1, 0, 0);
      target.drawImage(source, padding, padding, width * scale, height * scale, 0, 0, width, height);
    } finally { target.restore(); }
  } finally { source.width = source.height = 0; }
}

/** Paint in device-sized space so unbounded scenes, camera pan and zoom agree. */
export function drawContainerOpacity(ctx, container, paint, doc, mask) {
  const opacity = containerOpacity(container);
  if (opacity === 0 || container.visible === false) return;
  const layer = document.createElement("canvas");
  layer.width = ctx.canvas.width;
  layer.height = ctx.canvas.height;
  try {
    const target = layer.getContext("2d");
    if (!target) throw new Error("Container composition requires a Canvas2D context");
    target.setTransform(ctx.getTransform());
    if (container.layerBlur > 0) paintBlurredContainer(target, container.layerBlur, paint);
    else if (doc && !doc.isCanvasRoot) {
      withFrameClips(target, [{ ...effectivePage(doc), cornerRadius: doc.cornerRadius ?? 0 }], () => paint(target));
    } else paint(target);
    mask?.(target);
    ctx.save();
    try {
      // The ancestor clip remains in device space across this transform reset.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const mode = containerBlendMode(container);
      if (isCustomBlendMode(mode)) {
        compositeCustomContainer(ctx, layer, target, opacity, mode);
        return;
      }
      ctx.globalCompositeOperation = mode;
      if (ctx.globalCompositeOperation !== mode) throw new Error(`Unsupported container blend mode: ${mode}`);
      ctx.globalAlpha *= opacity;
      ctx.drawImage(layer, 0, 0);
    } finally { ctx.restore(); }
  } finally {
    layer.width = layer.height = 0;
  }
}

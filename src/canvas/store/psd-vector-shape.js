import { createPenNode } from "../editor/scene_model_paths.js";
import { matchesPsdPixels } from "./psd-pixel-cache.js";
import { drawPenNode, penOutlinePath } from "../editor/render_pen_node.js";

/** ag-psd returns document-space incoming, anchor and outgoing coordinates. */
function closedMaskPath(layer) {
  const mask = layer.vectorMask;
  if (!mask || mask.disable || mask.invert || mask.paths.length !== 1) return null;
  const [path] = mask.paths;
  if (path.open || (path.operation && path.operation !== "combine") || path.knots.length < 2) return null;
  if (!path.knots.every(knot => knot.points?.length === 6 && knot.points.every(Number.isFinite))) return null;
  const anchors = path.knots.map(({ points: [ix, iy, x, y, ox, oy] }, index) => ({
    x, y, in: ix === x && iy === y ? null : [ix - x, iy - y],
    out: ox === x && oy === y ? null : [ox - x, oy - y],
    close: index === path.knots.length - 1,
  }));
  return { ...createPenNode(anchors, "transparent", 0), fillRule: path.fillRule === "even-odd" ? "evenodd" : "nonzero" };
}

export function editablePsdVectorShape(layer, bitsPerChannel = 8) {
  if (layer.vectorMask?.fillStartsWithAllPixels) return null;
  const paint = layer.vectorFill;
  if (paint?.type !== "color" || layer.vectorStroke?.strokeEnabled || layer.vectorStroke?.fillEnabled === false ||
      (layer.effects && !layer.effects.disabled) || (layer.mask && !layer.mask.disabled)) return null;
  const rgb = [paint.color?.r, paint.color?.g, paint.color?.b];
  if (!rgb.every(Number.isFinite)) return null;
  const node = closedMaskPath(layer);
  if (!node) return null;
  const channel = value => {
    const unit = Math.min(1, Math.max(0, value / 255));
    // In a 32-bpc RGB document this descriptor uses the same linear samples as its composite.
    return Math.round(255 * (bitsPerChannel === 32 ? unit ** (1 / 2.2) : unit)).toString(16).padStart(2, "0");
  };
  const shape = { ...node, fill: "#" + rgb.map(channel).join(""), fillOpacity: layer.fillOpacity ?? 1 };
  if (!matchesPsdPixels(layer, shape, ctx => drawPenNode(ctx, shape))) return null;
  return shape;
}

/** Render a separate bitmap mask in layer-local coordinates, keeping source pixels editable. */
export function psdVectorMaskDataUrl(layer) {
  // A shape's cached raster is already clipped. A user mask may likewise be
  // Photoshop's rendered composite of user and vector masks (channel -2).
  if (!layer.imageData || layer.vectorFill || layer.vectorStroke || (layer.mask && !layer.mask.disabled)) return null;
  const node = closedMaskPath(layer);
  if (!node) return null;
  const canvas = document.createElement("canvas");
  canvas.width = layer.imageData.width;
  canvas.height = layer.imageData.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("psd-canvas-unavailable");
  context.translate(-(layer.left ?? 0), -(layer.top ?? 0));
  context.fillStyle = "#ffffff";
  context.fill(penOutlinePath(node), node.fillRule);
  return canvas.toDataURL("image/png");
}

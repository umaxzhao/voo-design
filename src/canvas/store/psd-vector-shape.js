import { createPenNode } from "../editor/scene_model_paths.js";
import { matchesPsdPixels } from "./psd-pixel-cache.js";
import { drawPenNode, penOutlinePath } from "../editor/render_pen_node.js";

/** ag-psd returns document-space incoming, anchor and outgoing coordinates. */
function closedMaskPath(path) {
  if (path.open || !Array.isArray(path.knots) || path.knots.length < 2) return null;
  if (!path.knots.every(knot => knot.points?.length === 6 && knot.points.every(Number.isFinite))) return null;
  const anchors = path.knots.map(({ points: [ix, iy, x, y, ox, oy] }, index) => ({
    x, y, in: ix === x && iy === y ? null : [ix - x, iy - y],
    out: ox === x && oy === y ? null : [ox - x, oy - y],
    close: index === path.knots.length - 1,
  }));
  return { ...createPenNode(anchors, "transparent", 0), fillRule: path.fillRule === "even-odd" ? "evenodd" : "nonzero" };
}

export function editablePsdVectorShape(layer, bitsPerChannel = 8) {
  const mask = layer.vectorMask;
  if (!mask || mask.disable || mask.invert || mask.fillStartsWithAllPixels || mask.paths.length !== 1) return null;
  const [path] = mask.paths;
  if (path.operation && path.operation !== "combine") return null;
  const paint = layer.vectorFill;
  if (paint?.type !== "color" || layer.vectorStroke?.strokeEnabled || layer.vectorStroke?.fillEnabled === false ||
      (layer.effects && !layer.effects.disabled) || (layer.mask && !layer.mask.disabled)) return null;
  const rgb = [paint.color?.r, paint.color?.g, paint.color?.b];
  if (!rgb.every(Number.isFinite)) return null;
  const node = closedMaskPath(path);
  if (!node) return null;
  const channel = value => {
    const unit = Math.min(1, Math.max(0, value / 255));
    // In a 32-bpc RGB document this descriptor uses the same linear samples as its composite.
    return Math.round(255 * (bitsPerChannel === 32 ? unit ** (1 / 2.2) : unit)).toString(16).padStart(2, "0");
  };
  const shape = { ...node, fill: "#" + rgb.map(channel).join(""), fillOpacity: layer.fillOpacity ?? 1 };
  if (!matchesPsdPixels(layer, shape, ctx => drawPenNode(ctx, shape))) return null;
  path.knots.forEach((knot, index) => {
    if (knot.linked) {
      const point = shape.points[index];
      point.psdLinkedHandles = [...(point.in ?? [0, 0]), ...(point.out ?? [0, 0])];
    }
  });
  return shape;
}

const maskOperators = { combine: "source-over", subtract: "destination-out", intersect: "destination-in", exclude: "xor" };

/** Render PSD document-space contours to an editable, layer-local alpha matte. */
function renderPsdVectorMask(layer) {
  const mask = layer.vectorMask;
  // A shape's raster is already clipped, and channel -2 may contain the combined user and vector mask.
  if (!mask || mask.disable || !layer.imageData || layer.vectorFill || layer.vectorStroke || (layer.mask && !layer.mask.disabled)) return null;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  const parts = [];
  for (const path of mask.paths) {
    const node = closedMaskPath(path);
    if (!node) return null;
    // The control hull bounds every cubic, including the closing segment.
    for (const { points } of path.knots) {
      for (let i = 0; i < points.length; i += 2) {
        left = Math.min(left, points[i]); right = Math.max(right, points[i]);
        top = Math.min(top, points[i + 1]); bottom = Math.max(bottom, points[i + 1]);
      }
    }
    const outline = penOutlinePath(node);
    if (!path.operation && parts.length) {
      // A continuation shares the preceding component's winding rule.
      parts.at(-1).path.addPath(outline);
    } else {
      const op = maskOperators[path.operation ?? "combine"];
      if (!op) return null;
      const part = { op, path: new Path2D(outline), rule: node.fillRule };
      parts.push(part);
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = layer.imageData.width;
  canvas.height = layer.imageData.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("psd-canvas-unavailable");
  // Sample fractional coverage on a bounded scratch tile and box-filter down to scene pixels.
  // This keeps the temporary 4x raster below 4 MiB even for very large source images.
  const tile = document.createElement("canvas");
  const scale = 4, tileSize = 256;
  tile.width = Math.min(tileSize, canvas.width) * scale;
  tile.height = Math.min(tileSize, canvas.height) * scale;
  const sample = tile.getContext("2d");
  if (!sample) throw new Error("psd-canvas-unavailable");
  const filled = parts.length ? ["destination-out", "destination-in"].includes(parts[0].op) : mask.fillStartsWithAllPixels;
  const outside = Boolean(filled && !parts.some(part => part.op === "destination-in")) !== Boolean(mask.invert);
  if (outside) {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  const originX = layer.left ?? 0, originY = layer.top ?? 0;
  const xStart = Math.max(0, Math.floor(left - originX)), yStart = Math.max(0, Math.floor(top - originY));
  const xEnd = Math.min(canvas.width, Math.ceil(right - originX)), yEnd = Math.min(canvas.height, Math.ceil(bottom - originY));
  sample.fillStyle = "#ffffff";
  context.imageSmoothingQuality = "medium";
  for (let y = yStart; y < yEnd; y += tileSize) {
    for (let x = xStart; x < xEnd; x += tileSize) {
      const w = Math.min(tileSize, xEnd - x), h = Math.min(tileSize, yEnd - y);
      sample.resetTransform();
      sample.globalCompositeOperation = "source-over";
      sample.clearRect(0, 0, tile.width, tile.height);
      if (filled) sample.fillRect(0, 0, tile.width, tile.height);
      sample.setTransform(scale, 0, 0, scale, -scale * (x + originX), -scale * (y + originY));
      for (const part of parts) {
        sample.globalCompositeOperation = part.op;
        sample.fill(part.path, part.rule);
      }
      if (mask.invert) {
        sample.resetTransform();
        sample.globalCompositeOperation = "xor";
        sample.fillRect(0, 0, tile.width, tile.height);
      }
      if (outside) context.clearRect(x, y, w, h);
      context.drawImage(tile, 0, 0, w * scale, h * scale, x, y, w, h);
    }
  }
  return canvas;
}

export function psdVectorMaskDataUrl(layer) {
  return renderPsdVectorMask(layer)?.toDataURL("image/png") ?? null;
}

/** A portable VOO file can replace its matte pixels without replacing the asset ID. */
export function matchesPsdVectorMask(source, grayscale) {
  const { width, height, data } = grayscale;
  if (width !== source.width || height !== source.height || data?.length !== width * height * 4 ||
      typeof Path2D === "undefined" || typeof document === "undefined") return false;
  const canvas = renderPsdVectorMask({ left: source.x, top: source.y, imageData: { width, height },
    vectorMask: source.descriptor });
  if (!canvas) return false;
  try {
    const ctx = canvas.getContext("2d");
    // Compare every exported mask sample, bounding temporary pixel reads on large layers.
    for (let y = 0; y < height; y += 64) {
      const alpha = ctx.getImageData(0, y, width, Math.min(64, height - y)).data;
      const start = y * width * 4;
      for (let i = 0; i < alpha.length; i += 4) {
        if (alpha[i + 3] !== data[start + i]) return false;
      }
    }
    return true;
  } finally { canvas.width = canvas.height = 0; }
}

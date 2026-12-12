import { isDefaultAdjustments, normalizeCornerRadius, resolveCornerRadii } from "../editor/scene_model_core.js";
import { yieldToMain } from "./yield_to_main.js";
import { packPresentationPptxAsync } from "./presentation-pptx-zip.js";
import {
  baseEntries,
  contentTypes,
  slideSize,
} from "./presentation-pptx-package.js";
import {
  groupXml,
  isClosedPath,
  notesXml,
  parseColor,
  pictureXml,
  relationships,
  resolveStrokeAlign,
  shapeXml,
  slideXml,
  textXml,
} from "./presentation-pptx-xml.js";

const IMAGE_TYPES = { "image/png": "png", "image/jpeg": "jpeg" };
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function throwIfAborted(signal) {
  if (signal?.aborted)
    throw new DOMException("Presentation export aborted", "AbortError");
}

function validateImage(image) {
  const extension = IMAGE_TYPES[image?.mimeType];
  const bytes = image?.bytes;
  const valid =
    extension &&
    bytes instanceof Uint8Array &&
    bytes.length > 3 &&
    Number.isFinite(image.width) &&
    image.width > 0 &&
    Number.isFinite(image.height) &&
    image.height > 0 &&
    (extension === "png"
      ? PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
      : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255);
  if (!valid)
    throw new Error(
      "Presentation image must be PNG or JPEG bytes with dimensions",
    );
  return { ...image, extension };
}

function sameBytes(left, right) {
  return (
    left.length === right.length &&
    left.every((byte, index) => byte === right[index])
  );
}

function registerMedia(image, media, entries) {
  const existing = media.find(
    (item) =>
      item.mimeType === image.mimeType && sameBytes(item.bytes, image.bytes),
  );
  if (existing) return existing.path;
  const path = `image${media.length + 1}.${image.extension}`;
  media.push({ ...image, path });
  entries.push([`ppt/media/${path}`, image.bytes]);
  return path;
}

function hasValidCropShape(crop) {
  return (
    crop &&
    [crop.x, crop.y, crop.width, crop.height].every(Number.isFinite) &&
    crop.width > 0 &&
    crop.height > 0
  );
}

function imageSourceRect(node, image) {
  if (!node.crop) return null;
  const { x, y, width, height } = node.crop;
  const left = Math.max(0, Math.min(image.width, x));
  const top = Math.max(0, Math.min(image.height, y));
  const right = Math.max(left, Math.min(image.width, x + width));
  const bottom = Math.max(top, Math.min(image.height, y + height));
  if (right <= left || bottom <= top) return null;
  if (left === 0 && top === 0 && right === image.width && bottom === image.height)
    return null;
  return {
    left: left / image.width,
    top: top / image.height,
    right: (image.width - right) / image.width,
    bottom: (image.height - bottom) / image.height,
  };
}

const FONT_WEIGHT_KEYWORDS = new Set([
  "normal",
  "bold",
  "lighter",
  "bolder",
  "thin",
  "hairline",
  "extra-light",
  "ultra-light",
  "light",
  "regular",
  "medium",
  "semi-bold",
  "demi-bold",
  "semibold",
  "extra-bold",
  "ultra-bold",
  "extrabold",
  "black",
  "heavy",
]);

function isValidFontWeight(weight) {
  if (weight === undefined || weight === null) return true;
  if (
    typeof weight === "string" &&
    FONT_WEIGHT_KEYWORDS.has(weight.toLowerCase())
  )
    return true;
  const num = Number(weight);
  return Number.isFinite(num) && num >= 100 && num <= 900;
}

function hasValidPathPoints(points) {
  if (!Array.isArray(points) || points.length === 0) return false;
  return points.every((pt) => {
    if (Array.isArray(pt)) {
      return (
        pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])
      );
    }
    if (pt && typeof pt === "object") {
      const okPos = Number.isFinite(pt.x) && Number.isFinite(pt.y);
      const okIn =
        !pt.in ||
        (Array.isArray(pt.in) &&
          pt.in.length >= 2 &&
          Number.isFinite(pt.in[0]) &&
          Number.isFinite(pt.in[1]));
      const okOut =
        !pt.out ||
        (Array.isArray(pt.out) &&
          pt.out.length >= 2 &&
          Number.isFinite(pt.out[0]) &&
          Number.isFinite(pt.out[1]));
      return okPos && okIn && okOut;
    }
    return false;
  });
}

const VALID_DASH_PRESETS = new Set(["solid", "dashed", "dotted"]);
const VALID_CAPS = new Set(["butt", "round", "square"]);
const VALID_JOINS = new Set(["miter", "round", "bevel"]);
const VALID_ARROW_CAPS = new Set([
  "lines",
  "triangle",
  "filled",
  "circle",
  "diamond",
]);
const VALID_ARROW_SIZES = new Set(["sm", "med", "lg"]);

function strokeReason(node) {
  if (node.strokeWidth > 0) {
    if (!parseColor(node.stroke)) return "unsupported-stroke-color";
    if (node.strokeWidthProfile && node.strokeWidthProfile !== "uniform")
      return "stroke-profile";
    const align = resolveStrokeAlign(node);
    if (align === "outside") return "stroke-align";
    if (align !== "center" && align !== "inside") return "stroke-align";
    if (
      node.kind === "path" &&
      !isClosedPath(node) &&
      node.strokeAlign &&
      node.strokeAlign !== "center"
    ) {
      return "stroke-align";
    }
    if (node.strokeDash && !VALID_DASH_PRESETS.has(node.strokeDash))
      return "stroke-dash";
    if (node.strokeCap && !VALID_CAPS.has(node.strokeCap))
      return "stroke-cap";
    if (node.strokeJoin && !VALID_JOINS.has(node.strokeJoin))
      return "stroke-join";
  }
  if (node.arrow || node.arrowStart || node.arrowEnd) {
    if (node.kind !== "path") return "unsupported-arrow";
    if (node.arrowCap && !VALID_ARROW_CAPS.has(node.arrowCap))
      return "unsupported-arrow-cap";
    if (
      node.arrowSize !== undefined &&
      node.arrowSize !== null &&
      typeof node.arrowSize === "string" &&
      !VALID_ARROW_SIZES.has(node.arrowSize)
    )
      return "unsupported-arrow-size";
  }
  return null;
}

// A page is only exported as editable objects when every visible layer is
// representable. One unsupported layer would otherwise silently change the
// composited result, so the caller rasterizes the entire page instead.
export function nodeReason(node) {
  if (!node || typeof node !== "object") return "invalid-node";
  if (
    !["text", "rect", "ellipse", "image", "path", "boolean"].includes(node.kind)
  )
    return `unsupported-node:${node.kind ?? "unknown"}`;
  if (
    node.clipTo ||
    node.maskId ||
    node.paint ||
    node.warpMesh ||
    node.perspectiveCorners ||
    node.puppetPins ||
    node.autoLayout
  )
    return "group-mask-or-transform";
  if (node.blendMode && node.blendMode !== "source-over") return "blend-mode";
  if (
    node.effects &&
    Object.entries(node.effects).some(
      ([key, effect]) => key !== "shadow" && effect?.enabled,
    )
  )
    return "layer-effects";
  if (node.adjustments && !isDefaultAdjustments(node.adjustments))
    return "adjustments";
  if (node.fillVariableId || node.strokeVariableId) return "dynamic-fill";
  if (node.gradient) {
    // Conic gradients have no DrawingML equivalent.
    const type = node.gradient.type;
    if (type === "conic") return "conic-gradient";
    if (type !== "linear" && type !== "radial") return "gradient-type";
    const stops = node.gradient.stops;
    if (!Array.isArray(stops) || !stops.length || stops.some((stop) => !parseColor(stop.color))) {
      return "gradient-stops";
    }
  }
  if (node.shear || node.scaleX || node.scaleY)
    return "complex-transform";
  if (
    node.fillHidden ||
    node.strokeHidden
  )
    return "complex-paint-opacity";
  if (
    ![
      node.x,
      node.y,
      node.width,
      node.height,
      node.rotation ?? 0,
      node.opacity ?? 1,
    ].every(Number.isFinite)
  )
    return "invalid-geometry";
  if (
    node.width <= 0 ||
    node.height <= 0 ||
    node.opacity < 0 ||
    node.opacity > 1
  ) {
    // Auto-sized text legitimately has a zero box: its anchor is the point it
    // paints from, so only a negative extent is invalid.
    const text = node.kind === "text";
    const invalidSize = text
      ? node.width < 0 || node.height < 0
      : node.width <= 0 || node.height <= 0;
    if (invalidSize || node.opacity < 0 || node.opacity > 1)
      return "invalid-geometry";
  }
  if (node.kind === "image") {
    // A picture part has no gradient paint of its own; falling back is honest.
    if (node.gradient) return "image-gradient";
    if (typeof node.imageId !== "string" || !node.imageId)
      return "missing-image-id";
    if (
      (node.crop && !hasValidCropShape(node.crop)) ||
      node.sourceRect ||
      node.warpControls
    )
      return "image-crop-or-paint";
    if (
      node.fill &&
      node.fill !== "transparent" &&
      node.fill !== "none" &&
      !parseColor(node.fill)
    )
      return "unsupported-fill-color";
    const strokeErr = strokeReason(node);
    if (strokeErr) return strokeErr;
    return null;
  }
  if (node.kind === "path") {
    if (!hasValidPathPoints(node.points)) return "invalid-path-geometry";
  }
  if (node.kind === "text") {
    if (
      typeof node.text !== "string" ||
      !Number.isFinite(node.fontSize) ||
      node.fontSize <= 0
    )
      return "invalid-text";
    if (
      !isValidFontWeight(node.fontWeight) ||
      !["left", "center", "right", "justify", undefined].includes(node.align)
    )
      return "complex-text-style";
    if ((node.lineHeight ?? 1.25) <= 0) return "complex-text-style";
  } else {
    const strokeErr = strokeReason(node);
    if (strokeErr) return strokeErr;
  }
  if (node.kind !== "image" && !parseColor(node.fill))
    return "unsupported-fill-color";
  return null;
}

/** True when no two leaves overlap, so group opacity can be applied per leaf. */
function leavesAreDisjoint(leaves) {
  const boxes = leaves.map((leaf) =>
    (leaf.rotation ?? 0) !== 0 ? rotatedBounds(leaf) : leaf,
  );
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      const overlaps =
        a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        a.y < b.y + b.height &&
        b.y < a.y + a.height;
      if (overlaps) return false;
    }
  }
  return true;
}

/** Axis-aligned bounds of a rotated layer, used only for clip decisions. */
function rotatedBounds(node) {
  const radians = ((node.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  const width = node.width * cos + node.height * sin;
  const height = node.width * sin + node.height * cos;
  return {
    x: node.x + node.width / 2 - width / 2,
    y: node.y + node.height / 2 - height / 2,
    width,
    height,
  };
}

/** Rigid rotation of a leaf around a container centre: exact and reversible. */
function rotateLeaf(leaf, container, degrees) {
  if (!degrees) return leaf;
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const cx = container.x + container.width / 2;
  const cy = container.y + container.height / 2;
  const lx = leaf.x + leaf.width / 2;
  const ly = leaf.y + leaf.height / 2;
  const dx = lx - cx;
  const dy = ly - cy;
  return {
    ...leaf,
    x: cx + dx * cos - dy * sin - leaf.width / 2,
    y: cy + dx * sin + dy * cos - leaf.height / 2,
    rotation: (leaf.rotation ?? 0) + degrees,
  };
}

/**
 * Clips one leaf against a clipping container.
 *
 * Returns null when the leaf was kept or hidden, or a reason string when the
 * result cannot be represented losslessly. Images carry the clip rectangle so
 * the picture can express it as a native `a:srcRect` crop.
 */
function clipLeaf(leaf, container, kept) {
  // A rotated layer is only safe when the clip keeps or hides it entirely:
  // trimming a rotated shape would need a new outline.
  const rotated = (leaf.rotation ?? 0) !== 0;
  const box = rotated ? rotatedBounds(leaf) : leaf;
  // Auto-sized text and zero-area layers have no rectangle to intersect, but
  // they still occupy a point. A clip that contains that point must keep the
  // layer: dropping it would silently delete real text from the slide.
  if (!(box.width > 0) || !(box.height > 0)) {
    const inside =
      box.x >= container.x &&
      box.x <= container.x + container.width &&
      box.y >= container.y &&
      box.y <= container.y + container.height;
    if (inside) kept.push(leaf);
    return null;
  }
  const left = Math.max(box.x, container.x);
  const top = Math.max(box.y, container.y);
  const right = Math.min(box.x + box.width, container.x + container.width);
  const bottom = Math.min(box.y + box.height, container.y + container.height);
  // Fully outside: the clip hides it completely, so dropping is exact.
  if (right <= left || bottom <= top) return null;
  const whole =
    left === box.x &&
    top === box.y &&
    right === box.x + box.width &&
    bottom === box.y + box.height;
  // A rounded clip only hides whole leaves exactly inside its straight core.
  const containerRadius = normalizeCornerRadius(container.cornerRadius);
  if (containerRadius > 0) {
    const radii = resolveCornerRadii(containerRadius, container.width, container.height);
    const inset = Math.max(radii.tl, radii.tr, radii.br, radii.bl);
    const insideCore =
      left >= container.x + inset &&
      top >= container.y + inset &&
      right <= container.x + container.width - inset &&
      bottom <= container.y + container.height - inset;
    if (!insideCore) return "group-clip";
  }
  if (whole) {
    kept.push(leaf);
    return null;
  }
  if (rotated) return "group-clip";
  if (leaf.kind === "image") {
    if (normalizeCornerRadius(leaf.cornerRadius) > 0 || leaf.shadow?.enabled) {
      return "group-clip";
    }
    const previous = leaf.clipRect;
    kept.push({
      ...leaf,
      clipRect: previous
        ? {
            x: Math.max(previous.x, left),
            y: Math.max(previous.y, top),
            width: Math.min(previous.x + previous.width, right) - Math.max(previous.x, left),
            height: Math.min(previous.y + previous.height, bottom) - Math.max(previous.y, top),
          }
        : { x: left, y: top, width: right - left, height: bottom - top },
    });
    return null;
  }
  // A filled rectangle can be trimmed exactly when no stroke or shadow would
  // be redrawn along the new edge and every rounded corner survives intact.
  // Ellipses and paths have no exact trimmed equivalent today: an ellipse
  // would need a custom-geometry arc/chord boundary and a path would need real
  // path intersection. Both keep the explicit reason so the page falls back
  // to a faithful raster instead of silently changing shape.
  if (leaf.kind !== "rect" || leaf.strokeWidth > 0 || leaf.shadow?.enabled) {
    return "group-clip";
  }
  const radii = resolveCornerRadii(leaf.cornerRadius, leaf.width, leaf.height);
  const corners = {
    tl: cornerAfterClip(radii.tl, leaf.x, leaf.y, left, top, right, bottom),
    tr: cornerAfterClip(radii.tr, leaf.x + leaf.width - radii.tr, leaf.y, left, top, right, bottom),
    br: cornerAfterClip(radii.br, leaf.x + leaf.width - radii.br, leaf.y + leaf.height - radii.br, left, top, right, bottom),
    bl: cornerAfterClip(radii.bl, leaf.x, leaf.y + leaf.height - radii.bl, left, top, right, bottom),
  };
  if (Object.values(corners).some((corner) => corner === null)) return "group-clip";
  const trimmed = {
    ...leaf,
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    cornerRadius: {
      tl: corners.tl,
      tr: corners.tr,
      br: corners.br,
      bl: corners.bl,
    },
  };
  kept.push(trimmed);
  return null;
}

/**
 * Radius that survives a clip: the arc box is either fully kept, or the corner
 * becomes square. A partially cut arc has no exact rounded-rect equivalent.
 */
function cornerAfterClip(radius, arcX, arcY, left, top, right, bottom) {
  if (!(radius > 0)) return 0;
  const kept =
    arcX >= left && arcY >= top && arcX + radius <= right && arcY + radius <= bottom;
  if (kept) return radius;
  const gone =
    arcX + radius <= left || arcY + radius <= top || arcX >= right || arcY >= bottom;
  return gone ? 0 : null;
}

/**
 * Flattens container nodes into paintable leaves. Group opacity, clipping and
 * masks change the composited result, so those containers are reported instead
 * of being silently approximated.
 */
/**
 * Builds the layer tree for one page: plain groups stay native `p:grpSp`
 * elements, clipping groups are flattened into exactly clipped leaves, and
 * anything that would change the composited result is reported.
 */
function pageTree(doc) {
  const ids = new Set(doc.nodes.map((node) => node.id));
  const children = new Map();
  for (const node of doc.nodes) {
    const parent = node.parentId && ids.has(node.parentId) ? node.parentId : null;
    if (!parent) continue;
    const list = children.get(parent);
    if (list) list.push(node);
    else children.set(parent, [node]);
  }
  const leavesOf = (items) =>
    items.flatMap((item) => (item.type === "leaf" ? [item.node] : leavesOf(item.children)));
  const walk = (node, alpha) => {
    if (node.visible === false) return [];
    const kids = children.get(node.id) || [];
    const own = alpha * (node.opacity ?? 1);
    if (!kids.length) {
      return [
        {
          type: "leaf",
          node:
            own !== 1
              ? { ...node, opacity: (node.opacity ?? 1) * alpha }
              : node,
        },
      ];
    }
    if (
      node.maskId ||
      node.clipTo ||
      (node.blendMode && node.blendMode !== "source-over")
    )
      return { reason: "group-mask-or-blend" };
    const inner = [];
    for (const kid of kids) {
      const result = walk(kid, own);
      if (!Array.isArray(result)) return result;
      inner.push(...result);
    }
    if (node.clipContent) {
      // A rotated clip is no longer an axis-aligned rectangle.
      if ((node.rotation ?? 0) !== 0) return { reason: "group-clip" };
      const leaves = leavesOf(inner);
      const kept = [];
      for (const leaf of leaves) {
        const reason = clipLeaf(leaf, node, kept);
        if (reason) return { reason };
      }
      // Nothing was trimmed or hidden: the clip has no visual effect, so the
      // nested groups below it stay editable instead of being flattened.
      const untouched =
        kept.length === leaves.length && kept.every((leaf, i) => leaf === leaves[i]);
      if (untouched) {
        return [{ type: "group", node, children: inner }];
      }
      return kept.map((leaf) => ({ type: "leaf", node: leaf }));
    }
    // PowerPoint has no group alpha: folding is exact only when nothing overlaps.
    if (inner.length && (node.opacity ?? 1) !== 1 && !leavesAreDisjoint(leavesOf(inner))) {
      return { reason: "group-opacity" };
    }
    // Degenerate boxes cannot carry a child coordinate space.
    if (!(node.width > 0) || !(node.height > 0)) return inner;
    return [{ type: "group", node, children: inner }];
  };
  const items = [];
  for (const node of doc.nodes) {
    if (node.parentId && ids.has(node.parentId)) continue;
    const result = walk(node, 1);
    if (!Array.isArray(result)) return result;
    items.push(...result);
  }
  return { items, leavesOf };
}

/**
 * Option 2 for a blend mode page: when there is exactly one blend leaf, it is
 * the topmost painted layer and the page background is opaque, the full-page
 * composite can be placed as a picture cropped to that leaf's bounds. Every
 * other layer stays native, and the picture's pixels are the same composite the
 * whole-page fallback used.
 */
function pageHasOpaqueBackdrop(doc) {
  const opaque = (color, alpha = 1) =>
    typeof color === "string" &&
    color !== "transparent" &&
    alpha === 1 &&
    Boolean(parseColor(color));
  if (opaque(doc.backgroundColor)) return true;
  // Opening a document promotes its page background onto the root Frame.
  const frame = doc.nodes.find(
    (node) => node.kind === "group" && (node.isFrame || node.frame),
  );
  return Boolean(frame && opaque(frame.fill, frame.fillOpacity ?? 1));
}

function blendRasterPlan(doc, tree = pageTree(doc)) {
  if (tree.reason) return null;
  if (!pageHasOpaqueBackdrop(doc)) return null;
  const leaves = tree.leavesOf(tree.items);
  const blends = leaves.filter(
    (node) => node.blendMode && node.blendMode !== "source-over",
  );
  if (blends.length !== 1) return null;
  const node = blends[0];
  if (leaves[leaves.length - 1] !== node) return null;
  if (node.x >= doc.width || node.y >= doc.height) return null;
  if (node.x + node.width <= 0 || node.y + node.height <= 0) return null;
  // Everything about the leaf except the blend must be exportable.
  if (nodeReason({ ...node, blendMode: "source-over" })) return null;
  return { node };
}

/** The picture frame and source crop for a blend region, clamped to the page. */
function blendRegion(node, imageWidth, imageHeight) {
  const left = Math.max(0, node.x);
  const top = Math.max(0, node.y);
  const right = Math.min(imageWidth, node.x + node.width);
  const bottom = Math.min(imageHeight, node.y + node.height);
  return {
    frame: {
      ...node,
      x: left,
      y: top,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top),
    },
    sourceRect: {
      left: left / imageWidth,
      top: top / imageHeight,
      right: (imageWidth - right) / imageWidth,
      bottom: (imageHeight - bottom) / imageHeight,
    },
  };
}

function pageReason(page, size) {
  const doc = page?.doc;
  if (!doc || !Array.isArray(doc.nodes)) return "missing-native-scene";
  if (doc.version !== 2) return "unsupported-scene-version";
  if (
    !Number.isFinite(doc.width) ||
    !Number.isFinite(doc.height) ||
    doc.width <= 0 ||
    doc.height <= 0
  )
    return "invalid-scene-size";
  // The deck is described in design pixels while `size` is already in EMU,
  // so compare after scaling. Comparing raw values rasterised every page.
  if (
    Math.abs(doc.width * size.scale - size.width) > 1 ||
    Math.abs(doc.height * size.scale - size.height) > 1
  )
    return "page-size-mismatch";
  if (
    doc.crop ||
    doc.timeline ||
    doc.background?.type ||
    (doc.backgroundColor &&
      doc.backgroundColor !== "transparent" &&
      !parseColor(doc.backgroundColor))
  )
    return "complex-page-style";
  const tree = pageTree(doc);
  if (tree.reason) return tree.reason;
  const plan = blendRasterPlan(doc, tree);
  for (const node of tree.leavesOf(tree.items)) {
    const reason = nodeReason(node);
    if (reason === "blend-mode" && plan?.node === node) continue;
    if (reason) return reason;
  }
  return null;
}

/**
 * Expresses an ancestor clip as an image crop.
 *
 * A clip only hides part of the picture, so the frame becomes the visible
 * rectangle and `a:srcRect` grows by the matching fraction of the source. An
 * existing layer crop is composed in, keeping both edits editable in PowerPoint.
 */
function clipSourceRect(node, base) {
  const clip = node.clipRect;
  if (!clip || node.width <= 0 || node.height <= 0) {
    return { frame: node, sourceRect: base };
  }
  const clamp01 = (value) => Math.max(0, Math.min(1, value));
  const left = clamp01((clip.x - node.x) / node.width);
  const top = clamp01((clip.y - node.y) / node.height);
  const right = clamp01((node.x + node.width - (clip.x + clip.width)) / node.width);
  const bottom = clamp01((node.y + node.height - (clip.y + clip.height)) / node.height);
  const l = base?.left ?? 0;
  const t = base?.top ?? 0;
  const r = base?.right ?? 0;
  const b = base?.bottom ?? 0;
  const width = 1 - l - r;
  const height = 1 - t - b;
  return {
    frame: { ...node, x: clip.x, y: clip.y, width: clip.width, height: clip.height },
    sourceRect: {
      left: l + width * left,
      top: t + height * top,
      right: r + width * right,
      bottom: b + height * bottom,
    },
  };
}

async function editableShapes(
  page,
  scale,
  resolveImage,
  signal,
  media,
  entries,
  cache,
  blendRaster = null,
) {
  const images = [];
  const tree = pageTree(page.doc);
  if (tree.reason) return { reason: tree.reason };
  let nextId = 2;
  const emitLeaf = async (node) => {
    const id = nextId;
    nextId += 1;
    if (blendRaster && node.id === blendRaster.nodeId) {
      const relationshipId = `rId${3 + images.length}`;
      images.push([relationshipId, "image", `../media/${blendRaster.path}`]);
      return pictureXml(
        id,
        blendRaster.frame,
        relationshipId,
        scale,
        blendRaster.sourceRect,
      );
    }
    if (node.kind === "image") {
      if (typeof resolveImage !== "function")
        return { reason: "image-resolver-unavailable" };
      try {
        if (!cache.has(node.imageId))
          cache.set(node.imageId, await resolveImage(node.imageId));
        const image = validateImage(cache.get(node.imageId));
        const path = registerMedia(image, media, entries);
        const relationshipId = `rId${3 + images.length}`;
        images.push([relationshipId, "image", `../media/${path}`]);
        const clipped = clipSourceRect(node, imageSourceRect(node, image));
        return pictureXml(id, clipped.frame, relationshipId, scale, clipped.sourceRect);
      } catch (error) {
        if (signal?.aborted) throw error;
        return { reason: "image-unavailable" };
      }
    }
    if (node.kind === "text") return textXml(id, node, scale);
    return shapeXml(id, node, scale);
  };
  const emit = async (items) => {
    let xml = "";
    for (const item of items) {
      throwIfAborted(signal);
      if (item.type === "leaf") {
        const result = await emitLeaf(item.node);
        if (typeof result === "object" && result?.reason) return result;
        xml += result;
      } else {
        const id = nextId;
        nextId += 1;
        const children = await emit(item.children);
        if (typeof children === "object" && children?.reason) return children;
        xml += groupXml(id, item.node, scale, children);
      }
    }
    return xml;
  };
  const result = await emit(tree.items);
  if (typeof result === "object" && result?.reason) return result;
  return { shapes: result, images };
}

async function pageParts(page, index, reason, options, state, size) {
  const { entries, media, cache, warnings } = state;
  let blendRaster = null;
  if (!reason) {
    const plan = blendRasterPlan(page.doc);
    if (plan) {
      if (typeof options.renderPage !== "function") reason = "blend-mode";
      else {
        throwIfAborted(options.signal);
        const image = validateImage(await options.renderPage(page));
        throwIfAborted(options.signal);
        const region = blendRegion(plan.node, image.width, image.height);
        if (region.frame.width > 0 && region.frame.height > 0) {
          const path = registerMedia(image, media, entries);
          blendRaster = { nodeId: plan.node.id, path, ...region };
        } else reason = "blend-mode";
      }
    }
  }
  let built = reason
    ? null
    : await editableShapes(
        page,
        size.scale,
        options.resolveImage,
        options.signal,
        media,
        entries,
        cache,
        blendRaster,
      );
  if (built?.reason) reason = built.reason;
  if (reason) {
    console.info(`[presentation-export] raster ${page.id}: ${reason}`);
    if (typeof options.renderPage !== "function") {
      throw new Error(
        `Page ${page.id} requires raster fallback (${reason}), but renderPage is unavailable`,
      );
    }
    throwIfAborted(options.signal);
    const image = validateImage(await options.renderPage(page));
    throwIfAborted(options.signal);
    const path = registerMedia(image, media, entries);
    // A mismatched source page fits inside the deck without stretching its aspect ratio.
    const fit = Math.min(size.width / image.width, size.height / image.height);
    const rectangle = {
      x: (size.width - image.width * fit) / 2 / size.scale,
      y: (size.height - image.height * fit) / 2 / size.scale,
      width: (image.width * fit) / size.scale,
      height: (image.height * fit) / size.scale,
    };
    built = {
      shapes: pictureXml(2, rectangle, "rId3", size.scale),
      images: [["rId3", "image", `../media/${path}`]],
    };
    warnings.push({ pageId: page.id, reason });
  }
  const number = index + 1;
  entries.push([
    `ppt/slides/slide${number}.xml`,
    slideXml(
      built.shapes,
      reason ? "#ffffff" : (page.doc.backgroundColor ?? "transparent"),
    ),
  ]);
  entries.push([
    `ppt/notesSlides/notesSlide${number}.xml`,
    notesXml(page.notes),
  ]);
  entries.push([
    `ppt/slides/_rels/slide${number}.xml.rels`,
    relationships([
      ["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"],
      ["rId2", "notesSlide", `../notesSlides/notesSlide${number}.xml`],
      ...built.images,
    ]),
  ]);
  entries.push([
    `ppt/notesSlides/_rels/notesSlide${number}.xml.rels`,
    relationships([
      ["rId1", "notesMaster", "../notesMasters/notesMaster1.xml"],
      ["rId2", "slide", `../slides/slide${number}.xml`],
    ]),
  ]);
}

/** Export ordered native scene pages. Unsupported pages require explicit full-page rendering. */
export async function buildPresentationPptx(
  deck,
  { resolveImage, renderPage, signal, onProgress } = {},
) {
  if (!deck || !Array.isArray(deck.pages) || deck.pages.length === 0) {
    throw new TypeError("Presentation must contain at least one page");
  }
  const ids = new Set();
  for (const page of deck.pages) {
    if (!page || typeof page.id !== "string" || !page.id || ids.has(page.id)) {
      throw new TypeError("Presentation pages require unique IDs");
    }
    ids.add(page.id);
  }
  const size = slideSize(deck.width, deck.height);
  const state = {
    entries: baseEntries(deck, size),
    media: [],
    cache: new Map(),
    warnings: [],
  };
  for (const [index, page] of deck.pages.entries()) {
    throwIfAborted(signal);
    onProgress?.({ page: index + 1, total: deck.pages.length, stage: "page" });
    await pageParts(
      page,
      index,
      pageReason(page, deck),
      { resolveImage, renderPage, signal },
      state,
      size,
    );
    // One page's XML and media can be large; let the canvas paint between pages.
    await yieldToMain();
  }
  state.entries.push(["[Content_Types].xml", contentTypes(deck.pages.length)]);
  const mark = (label) => {
    try { performance.mark(label); } catch {}
  };
  const measure = (name, start, end) => {
    try { performance.measure(name, start, end); } catch {}
  };
  mark("voo-export:pack:start");
  const packed = await packPresentationPptxAsync(state.entries, { signal });
  mark("voo-export:pack:end");
  measure("voo-export:pack", "voo-export:pack:start", "voo-export:pack:end");
  mark("voo-export:blob:start");
  const blob = new Blob([packed], {
    type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  });
  mark("voo-export:blob:end");
  measure("voo-export:blob", "voo-export:blob:start", "voo-export:blob:end");
  return { blob, warnings: state.warnings };
}

/**
 * Writes one VOO page as a native Figma document, reusing the schema and
 * version of the `.fig` it was opened from. Editable layers are serialized
 * using the same Kiwi records the importer reads; unsupported layer kinds are
 * reported by `figSaveLosses` before the file is written.
 */
import { activePsdTextCoverage } from "../editor/psd-text-coverage.js";
import { parseGradient, isCssGradient } from "../color_picker/gradient_fill.js";
import { NODE_KIND } from "../editor/scene_doc_factory.js";
import { bytesToBase64 } from "../../shared/base64.js";
import { pathData } from "../editor/editor_svg_shapes.js";
import { nativeLayerTransform } from "./figma-node-transform.js";
import { nativeCornerFields, nativeStrokeFields } from "./figma-node-properties.js";
import { importedTextCache } from "../editor/imported-text-cache.js";
import { canReuseNativePath, figmaTextCurve, nativeTextCurveFields, nativeStraightTextFields } from "./figma-text-path.js";
import { exportFontFace } from "./figma-text.js";
import { parseFigmaPathContours } from "./figma-path-nodes.js";
import { nativeImagePaintTransform, IMAGE_FILTER_FIELDS } from "./figma-image-paint.js";
import { booleanOutlineNode } from "../editor/boolean-outline.js";
import { normalizeConstraints } from "../editor/constraint-values.js";

/** Layers written here live in their own session; the file's DOCUMENT and CANVAS use session 0. */
const LAYER_SESSION_ID = 1;
const DOCUMENT_GUID = { sessionID: 0, localID: 0 };
const CANVAS_GUID = { sessionID: 0, localID: 1 };
const IDENTITY = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
const HEX_COLOR = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i;
/** Fractional positions are two printable characters, so this is the most siblings one parent can hold. */
const MAX_SIBLINGS = 94 * 94;
/** Editor constraint modes as Figma's ConstraintType names. */
const CONSTRAINT_H = { left: "MIN", right: "MAX", leftRight: "STRETCH", center: "CENTER", scale: "SCALE" };
const CONSTRAINT_V = { top: "MIN", bottom: "MAX", topBottom: "STRETCH", center: "CENTER", scale: "SCALE" };

const WRITABLE_KINDS = new Set([NODE_KIND.GROUP, NODE_KIND.RECT, NODE_KIND.ELLIPSE, NODE_KIND.TEXT, NODE_KIND.IMAGE, NODE_KIND.PATH, NODE_KIND.BOOLEAN]);

/** Figma has no Boolean layer here, so a Boolean writes its merged outline as one editable path. */
function exportNode(node) {
  return node.kind === NODE_KIND.BOOLEAN ? booleanOutlineNode(node) : node;
}
/** Region nodes are slice markers for export, not design content. They are not reported as losses. */
const SILENT_KINDS = new Set([NODE_KIND.REGION]);

/**
 * `#rrggbb` or `#rrggbbaa` as a Figma colour; null for anything else (including
 * "transparent"). Designs repeat a few colours, so results are cached and
 * callers treat them as read-only.
 */
const parsedColors = new Map();
export function parseHexColor(value) {
  if (typeof value !== "string") return null;
  if (parsedColors.has(value)) return parsedColors.get(value);
  const match = HEX_COLOR.exec(value);
  let color = null;
  if (match) {
    const hex = match[1];
    const channel = (offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255;
    const alpha = match[2] ? parseInt(match[2], 16) / 255 : 1;
    color = { r: channel(0), g: channel(2), b: channel(4), a: alpha };
  }
  if (parsedColors.size < 4096) parsedColors.set(value, color);
  return color;
}

/** A solid paint for a VOO fill or stroke, or none. */
function solidPaints(value) {
  const color = parseHexColor(value);
  if (!color) return [];
  return [{ type: "SOLID", color: { r: color.r, g: color.g, b: color.b, a: 1 }, opacity: color.a, visible: true, blendMode: "NORMAL" }];
}

/** Figma's BlendMode enum, without the editor's PSD-only modes. */
const FIGMA_BLEND_MODES = new Set(["NORMAL", "DARKEN", "MULTIPLY", "LINEAR_BURN", "COLOR_BURN", "LIGHTEN", "SCREEN", "LINEAR_DODGE", "COLOR_DODGE", "OVERLAY", "SOFT_LIGHT", "HARD_LIGHT", "DIFFERENCE", "EXCLUSION", "HUE", "SATURATION", "COLOR", "LUMINOSITY"]);

/** An editor blend mode as a Figma BlendMode name; unknown and PSD-only modes become NORMAL. */
const blendNameCache = new Map();
function figmaBlendMode(blendMode = "source-over") {
  let name = blendNameCache.get(blendMode);
  if (name === undefined) {
    const upper = String(blendMode).replaceAll("-", "_").toUpperCase();
    name = FIGMA_BLEND_MODES.has(upper) ? upper : "NORMAL";
    blendNameCache.set(blendMode, name);
  }
  return name;
}

/** Editor export presets as native export settings; formats Figma lacks are skipped. */
const EXPORT_IMAGE_TYPES = { "image/png": "PNG", "image/jpeg": "JPEG", "image/svg+xml": "SVG" };
function exportSettingOf(preset) {
  const imageType = EXPORT_IMAGE_TYPES[preset?.type];
  if (!imageType) return null;
  const quality = Number(preset.quality);
  return { suffix: typeof preset.suffix === "string" ? preset.suffix : "", imageType,
    constraint: { type: "CONTENT_SCALE", value: Number.isFinite(preset.scale) ? preset.scale : 1 },
    ...(preset.transparent === false ? { backgroundType: "SOLID" } : {}),
    ...(imageType === "JPEG" && preset.quality != null && Number.isFinite(quality) ? { quality } : {}) };
}

/** Every stroke paint, like the fill list: primary first, then the stacked extras. */
function strokePaintsOf(node, imageAssets) {
  if (Array.isArray(node.strokes) && node.strokes.length) {
    return node.strokes.flatMap((stroke) => paintOf(stroke.stroke, stroke.strokeOpacity ?? 1, stroke.visible !== false, stroke.blendMode));
  }
  if (!(node.strokeWidth > 0)) return [];
  // An image stroke keeps its asset and sampling style, as an image fill does.
  const imageAsset = node.strokeImageId ? imageAssets?.get(node.strokeImageId) : null;
  if (imageAsset) {
    return paintOf(null, node.strokeOpacity ?? 1, node.strokeHidden !== true, undefined, imageAsset, {
      imageScaleMode: node.strokeImageScaleMode,
      imageTransform: node.strokeImageTransform,
      imageTileScale: node.strokeImageTileScale,
      imageRotation: node.strokeImageRotation,
    });
  }
  // A gradient stroke has no hex colour; keep it as a native paint. Its own
  // sub-opacity multiplies the paint opacity, like a fill's. A hidden stroke
  // keeps its paint but is written invisible, as Figma toggles stroke visibility.
  const paints = solidPaints(node.stroke);
  const opacity = Number.isFinite(node.strokeOpacity) ? Math.max(0, Math.min(1, node.strokeOpacity)) : 1;
  const visible = node.strokeHidden !== true;
  return paints.length ? paints.map((paint) => ({ ...paint, opacity: paint.opacity * opacity, visible }))
    : paintOf(node.stroke, opacity, visible);
}

function paintOf(fill, opacity = 1, visible = true, blendMode = "source-over", imageAsset = null, imageStyle = null) {
  const blend = figmaBlendMode(blendMode);
  if (imageAsset) {
    // A manual crop keeps its normalized sampling matrix (six finite numbers).
    const sampling = imageStyle?.imageTransform;
    const matrix = Array.isArray(sampling) && sampling.length === 6 && sampling.every(Number.isFinite) ? sampling : null;
    const scaleMode = imageStyle?.imageScaleMode ?? "fill";
    const rotation = Number.isFinite(imageStyle?.imageRotation) ? imageStyle.imageRotation : 0;
    return [{
      type: "IMAGE",
      opacity,
      visible,
      blendMode: blend,
      transform: matrix ? nativeImagePaintTransform(matrix) : IDENTITY,
      image: { hash: imageAsset.hash, name: imageAsset.name ?? "Image" },
      imageScaleMode: ({fill:"FILL",fit:"FIT",tile:"TILE",crop:"STRETCH"})[scaleMode] ?? "FILL",
      // Native rotation is a quarter turn on Fill/Fit/Tile; a crop bakes it into the sampling matrix.
      ...(rotation !== 0 && scaleMode !== "crop" ? { rotation } : {}),
      // Tiled fills repeat the image at its scale; Figma stores it on the paint.
      ...(scaleMode === "tile" ? { scale: imageStyle.imageTileScale > 0 ? imageStyle.imageTileScale : 1 } : {}),
      imageShouldColorManage: true,
      originalImageWidth: imageAsset.width ?? 0,
      originalImageHeight: imageAsset.height ?? 0,
    }];
  }
  if (!isCssGradient(fill)) {
    // Build the paint once with its final opacity and blend, instead of
    // constructing a default paint and copying it.
    const color = parseHexColor(fill);
    if (!color) return [];
    return [{ type: "SOLID", color: { r: color.r, g: color.g, b: color.b, a: 1 },
      opacity: color.a * opacity, visible, blendMode: blend }];
  }
  const gradient = parseGradient(fill);
  // Native Figma paints have no representation for the SVG mesh composite.
  // Report this through figSaveLosses instead of failing on absent ramp stops.
  if (gradient.type === "mesh") return [];
  const kinds = { linear: "GRADIENT_LINEAR", radial: "GRADIENT_RADIAL", angular: "GRADIENT_ANGULAR", diamond: "GRADIENT_DIAMOND" };
  const stops = gradient.stops.map((stop) => ({
    position: stop.position / 100,
    color: { ...parseHexColor(stop.color), a: (stop.opacity ?? 100) / 100 },
  }));
  const g = gradient.geometry ?? gradient;
  if (gradient.type !== "linear") {
    const width = (g.width ?? 100) / 100, height = (g.height ?? 100) / 100;
    // A conic gradient's start angle is the rotation of its basis.
    const angle = gradient.type === "angular" ? (parseFloat(gradient.angle) || 0) * Math.PI / 180 : 0;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const m00 = width * cos, m10 = width * sin, m01 = -height * sin, m11 = height * cos;
    const cx = (g.centerX ?? 50) / 100, cy = (g.centerY ?? 50) / 100;
    return [{ type: kinds[gradient.type], stops, opacity, visible, blendMode: blend,
      transform: { m00, m10, m01, m11, m02: cx - (m00 + m01) / 2, m12: cy - (m10 + m11) / 2 } }];
  }
  if (g.startX === undefined) {
    // A line with no endpoints is centred on the gradient's centre, not 50%.
    const centerX = g.centerX ?? 50, centerY = g.centerY ?? 50;
    const radians = parseFloat(gradient.angle) * Math.PI / 180;
    const dx = Math.sin(radians), dy = -Math.cos(radians);
    g.startX = centerX - dx * 50; g.endX = centerX + dx * 50;
    g.startY = centerY - dy * 50; g.endY = centerY + dy * 50;
  }
  const sx = (g.startX ?? 0) / 100, sy = (g.startY ?? 50) / 100;
  const ex = (g.endX ?? 100) / 100, ey = (g.endY ?? 50) / 100;
  const dx = ex - sx, dy = ey - sy;
  return [{ type: kinds[gradient.type] ?? kinds[gradient.kind] ?? "GRADIENT_LINEAR",
    stops, opacity, visible, blendMode: blend,
    transform: { m00: dx, m10: dy, m01: -dy, m11: dx, m02: sx + dy / 2, m12: sy - dx / 2 } }];
}

/**
 * Editor adjustments as the native image filter sliders, or null when none is
 * set. Only sliders the file's schema declares are written; older schemas name
 * fewer of them and the encoder would drop the rest.
 */
function imageFilterOf(adjustments, schema) {
  if (!adjustments) return null;
  const native = enumNames(schema, "PaintFilterMessage");
  const filter = {};
  for (const [field, scale] of Object.entries(IMAGE_FILTER_FIELDS)) {
    if (native.size && !native.has(field)) continue;
    const entry = adjustments[field];
    if (!entry || entry.enabled === false) continue;
    const value = Number(entry.value);
    if (!Number.isFinite(value) || value === 0) continue;
    filter[field] = Math.max(-1, Math.min(1, value / scale));
  }
  return Object.keys(filter).length ? filter : null;
}

function fillsOf(node, imageAssets) {
  // A stacked fill owns its own scale mode, crop and tile scale; fall back to the node's for a bare paint.
  if (Array.isArray(node.fills)) return node.fills.flatMap((paint) =>
    paintOf(paint.fill, paint.opacity, paint.visible, paint.blendMode, imageAssets.get(paint.imageId),
      paint.imageScaleMode ? paint : node));
  if (node.kind === NODE_KIND.IMAGE && node.imageId) {
    // The paint has its own blend mode, separate from the layer's. Older
    // documents only carry the layer mode, so fall back to it.
    const blend = node.fillBlendMode ?? node.blendMode;
    return paintOf(null, node.fillOpacity ?? 1, node.fillHidden !== true, blend, imageAssets.get(node.imageId), node);
  }
  return paintOf(node.fill, node.fillOpacity ?? 1, node.fillHidden !== true, node.fillBlendMode,
    imageAssets.get(node.imageId), node);
}

/** Whether a fill can be written: absent, transparent, or a plain hex colour. */
function hasSupportedFill(node) {
  const supported = (fill) => fill === undefined || fill === null || fill === "transparent" || parseHexColor(fill) !== null ||
    (isCssGradient(fill) && parseGradient(fill).type !== "mesh");
  return Array.isArray(node.fills) ? node.fills.every(paint => paint.visible === false || supported(paint.fill)) : node.fillHidden === true || supported(node.fill);
}

/** SVG meshes also have no native Figma stroke paint; do not silently omit them. */
function hasUnsupportedMeshStroke(node) {
  if (node.visible === false || node.opacity === 0) return false;
  const lost = (stroke) => stroke.visible !== false && stroke.strokeWidth > 0 &&
    stroke.strokeOpacity !== 0 && isCssGradient(stroke.stroke) && parseGradient(stroke.stroke).type === "mesh";
  return (node.strokeHidden !== true && lost(node)) || (node.strokes ?? []).some(lost);
}

function isWritable(node) {
  return WRITABLE_KINDS.has(node.kind);
}

/**
 * What a Figma save of this page would drop, as `{ key, params }` entries.
 * Kept next to `buildFigContainer` so the warning and the file never disagree.
 */
export function figSaveLosses(sceneDoc, { pageCount } = {}) {
  const losses = [];
  if (pageCount > 1) losses.push({ key: "save.loss.pages" });
  const nodes = sceneDoc?.nodes ?? [];
  const kinds = new Set(
    nodes
      .filter((node) => !isWritable(node) && !SILENT_KINDS.has(node.kind))
      .map((node) => node.kind),
  );
  if (kinds.size > 0) losses.push({ key: "fig.save.lossKinds", params: { kinds: [...kinds].join(", ") } });
  let straight = 0, relayout = 0;
  for (const node of nodes) {
    if (node.kind !== NODE_KIND.TEXT || !node.textPath) continue;
    const curve = figmaTextCurve(node);
    if (!curve) straight++;
    else if (importedTextCache(node) && !canReuseNativePath(node, { x: node.width, y: node.height }, curve.align)) relayout++;
  }
  if (straight) losses.push({ key: "fig.save.lossTextPath", params: { count: straight } });
  if (relayout) losses.push({ key: "fig.save.lossPathGlyphs", params: { count: relayout } });
  const unsupportedFills = nodes.filter((node) => isWritable(node) && (!hasSupportedFill(node) || hasUnsupportedMeshStroke(node))).length;
  if (unsupportedFills > 0) losses.push({ key: "fig.save.lossFills", params: { count: unsupportedFills } });
  const cachedPsdText = nodes.filter(node => node.kind === NODE_KIND.TEXT && activePsdTextCoverage(node)).length;
  if (cachedPsdText) losses.push({ key: "fig.save.lossPsdTextPixels", params: { count: cachedPsdText } });
  // Editor-only blend modes are written as NORMAL.
  const blendLosses = nodes.filter((node) => [node.blendMode, node.fillBlendMode,
    ...(Array.isArray(node.fills) ? node.fills.map((paint) => paint.blendMode) : []),
    ...(Array.isArray(node.strokes) ? node.strokes.map((stroke) => stroke.blendMode) : [])]
    .some((mode) => mode && mode !== "source-over" && figmaBlendMode(mode) === "NORMAL")).length;
  if (blendLosses) losses.push({ key: "fig.save.lossBlendModes", params: { count: blendLosses } });
  // Native strokes share one weight; differing per-paint widths collapse to it.
  const strokeWidthLosses = nodes.filter((node) => Array.isArray(node.strokes) && node.strokes.length > 1
    && new Set(node.strokes.map((stroke) => stroke?.strokeWidth)).size > 1).length;
  if (strokeWidthLosses) losses.push({ key: "fig.save.lossStrokeWidths", params: { count: strokeWidthLosses } });
  // Vertical writing has no native field; the text is saved horizontal.
  const verticalText = nodes.filter(node => node.kind === NODE_KIND.TEXT && node.direction === "vertical").length;
  if (verticalText) losses.push({ key: "fig.save.lossVerticalText", params: { count: verticalText } });
  // Baseline shift is editor-only; the text is saved on its baseline.
  const baselineShift = nodes.filter(node => node.kind === NODE_KIND.TEXT && Number.isFinite(node.baselineShift) && node.baselineShift !== 0).length;
  if (baselineShift) losses.push({ key: "fig.save.lossBaselineShift", params: { count: baselineShift } });
  return losses;
}

/** Figma's fractional position for the n-th sibling, in order. */
function positionKey(index) {
  if (index >= MAX_SIBLINGS) throw new Error("fig-too-many-siblings");
  return String.fromCharCode(33 + Math.floor(index / 94)) + String.fromCharCode(33 + (index % 94));
}

/** The nearest ancestor that is written as a Figma frame, or null for the page root. */

function writtenParentId(node, byId) {
  let id = node.parentId;
  while (id) {
    const parent = byId.get(id);
    if (!parent) return null;
    if (parent.kind === NODE_KIND.GROUP) return parent.id;
    id = parent.parentId;
  }
  return null;
}

/** Figma effect records for a node's shadows and blurs, bottom to top. */
function effectsOf(node) {
  // Most layers have no effect; skip the closures and the list for them.
  const present = node.effects ?? {};
  if (!present.shadow && !present.shadows?.length && !present.innerShadow && !present.innerShadows?.length
    && !node.shadow?.enabled && !node.noise && !(node.layerBlur > 0) && !(node.backgroundBlur > 0)) return [];
  const effects = [];
  const color = (hex, opacity = 100) => {
    const value = parseHexColor(hex);
    const alpha = Math.max(0, Math.min(1, opacity / 100));
    return value ? { r: value.r, g: value.g, b: value.b, a: value.a * alpha }
      : { r: 0, g: 0, b: 0, a: alpha };
  };
  const shadows = (single, many, type) => {
    const list = Array.isArray(many) && many.length ? many : (single ? [single] : []);
    for (const shadow of list) {
      if (!shadow?.enabled) continue;
      effects.push({ type, visible: true, radius: shadow.blur ?? 0, spread: shadow.spread ?? 0,
        color: color(shadow.color, shadow.opacity ?? 100),
        offset: { x: shadow.offsetX ?? 0, y: shadow.offsetY ?? 0 }, blendMode: "NORMAL" });
    }
  };
  // Text carries its own shadow field, separate from the effect list.
  if (node.shadow?.enabled) effects.push({ type: "DROP_SHADOW", visible: true, radius: node.shadow.blur ?? 0, spread: 0,
    color: color(node.shadow.color), offset: { x: node.shadow.offsetX ?? 0, y: node.shadow.offsetY ?? 0 }, blendMode: "NORMAL" });
  shadows(node.effects?.shadow, node.effects?.shadows, "DROP_SHADOW");
  shadows(node.effects?.innerShadow, node.effects?.innerShadows, "INNER_SHADOW");
  if (node.noise) {
    const rgb = (hex) => ({ ...(parseHexColor(hex) ?? { r: 0, g: 0, b: 0 }), a: 1 });
    effects.push({ type: "NOISE", visible: true, opacity: node.noise.opacity ?? 1,
      noiseSize: { x: node.noise.size ?? 1, y: node.noise.size ?? 1 }, density: node.noise.density ?? 0.5, seed: node.noise.seed ?? 0,
      color: rgb(node.noise.color),
      ...(node.noise.secondaryColor ? { noiseType: "MULTITONE", secondaryColor: rgb(node.noise.secondaryColor) } : { noiseType: "MONOTONE" }),
      blendMode: figmaBlendMode(node.noise.blendMode) });
  }
  if (node.layerBlur > 0) effects.push({ type: "FOREGROUND_BLUR", visible: true, radius: node.layerBlur * 2 });
  if (node.backgroundBlur > 0) effects.push({ type: "BACKGROUND_BLUR", visible: true, radius: node.backgroundBlur });
  return effects;
}

/**
 * One entry per layer, or per mask with the layers that clip to it.
 *
 * Figma masks clip every sibling above them, so when a layer clipping to a
 * mask is not already the contiguous run above it (or an unrelated sibling
 * sits between them), the mask and its layers share a group: the mask then
 * clips exactly them, not the siblings around them.
 */
function clipEntries(list) {
  const members = new Map();
  for (const node of list) {
    if (!node.clipTo) continue;
    const bucket = members.get(node.clipTo);
    if (bucket) bucket.push(node); else members.set(node.clipTo, [node]);
  }
  if (members.size === 0) return list.map((node) => ({ node }));
  const position = new Map(list.map((node, at) => [node.id, at]));
  const groupOf = new Map();
  const combined = new Set();
  for (const node of list) {
    const clipped = members.get(node.id);
    if (!clipped) continue;
    const at = position.get(node.id);
    const run = list.slice(at + 1, at + 1 + clipped.length);
    const after = list[at + 1 + clipped.length];
    // The mask's segment must hold exactly its layers: a following ordinary
    // sibling would be clipped too, and a following mask ends the segment.
    if (run.length === clipped.length && run.every((other, offset) => other === clipped[offset])
      && (!after || after.maskBase === true)) continue;
    combined.add(node);
    for (const member of clipped) groupOf.set(member, node);
  }
  const entries = [];
  for (const node of list) {
    if (groupOf.has(node)) continue;
    entries.push(combined.has(node) ? { group: node, members: members.get(node.id) } : { node });
  }
  return entries;
}

function layerRecord({ guid, parentGuid, position, node: rawNode, frame, imageAssets, blobs, schema }) {
  const node = exportNode(rawNode);
  const isText = node.kind === NODE_KIND.TEXT;
  const effects = effectsOf(node);
  const fontName = isText ? exportFontFace(node) : null;
  const fontSize = Math.max(1, Number.isFinite(node.fontSize) ? node.fontSize : 16);
  // Fields equal to the reader's defaults are left out of the file.
  const opacity = Math.min(1, Math.max(0, Number.isFinite(node.opacity) ? node.opacity : 1));
  const blendMode = figmaBlendMode(node.blendMode);
  // A missing geometry value must not become NaN or an undefined struct field.
  const placed = ["x", "y", "width", "height"].every((field) => Number.isFinite(node[field]))
    ? node : { ...node, x: Number.isFinite(node.x) ? node.x : 0, y: Number.isFinite(node.y) ? node.y : 0,
      width: Number.isFinite(node.width) ? node.width : 0, height: Number.isFinite(node.height) ? node.height : 0 };
  const exportSettings = (Array.isArray(node.exportPresets) ? node.exportPresets : []).map(exportSettingOf).filter(Boolean);
  // A stacked stroke list may carry the width when the primary field is absent.
  const strokeWidth = node.strokeWidth > 0 ? node.strokeWidth
    : (Array.isArray(node.strokes) ? node.strokes.find((stroke) => stroke?.strokeWidth > 0)?.strokeWidth : undefined);
  const fillPaints = fillsOf(node, imageAssets);
  // Figma keeps image filters on the paint; the first image fill carries them.
  const filter = imageFilterOf(node.adjustments, schema);
  if (filter) {
    const imagePaint = fillPaints.find((paint) => paint.type === "IMAGE");
    if (imagePaint) imagePaint.paintFilter = filter;
  }
  const base = {
    guid,
    phase: "CREATED",
    parentIndex: { guid: parentGuid, position },
    name: node.name || "Layer",
    ...(node.visible === false ? { visible: false } : {}),
    ...(node.locked === true ? { locked: true } : {}),
    // A group with no blend mode passes its children through instead of isolating them.
    ...(node.kind === NODE_KIND.GROUP && (node.blendMode ?? "source-over") === "source-over"
      ? { blendMode: "PASS_THROUGH" } : blendMode === "NORMAL" ? {} : { blendMode }),
    ...(opacity === 1 ? {} : { opacity }),
    size: {
      x: isText && node.boxWidth > 0 ? node.boxWidth : Math.max(1, placed.width),
      y: isText ? Math.max(placed.height, fontSize * 1.2, 1) : placed.height,
    },
    transform: nativeLayerTransform(placed, frame),
    ...(strokeWidth > 0 ? { strokeWeight: strokeWidth } : {}),
    fillPaints,
    strokePaints: strokePaintsOf(node, imageAssets),
    ...(exportSettings.length ? { exportSettings } : {}),
  };
  // Optional fields are set only when present: no empty spread object per layer.
  if (strokeWidth > 0) Object.assign(base, nativeStrokeFields({ ...node, strokeWidth }));
  // Figma serializes the blur radius. Canvas2D stores Gaussian sigma.
  if (effects.length) base.effects = effects;
  if (node.cornerSmoothing > 0) base.cornerSmoothing = node.cornerSmoothing;
  // Pin constraints of a frame child, in Figma's ConstraintType vocabulary.
  if (node.constraints) {
    const constraints = normalizeConstraints(node.constraints);
    base.horizontalConstraint = CONSTRAINT_H[constraints.horizontal];
    base.verticalConstraint = CONSTRAINT_V[constraints.vertical];
  }
  // A child of an auto-layout frame keeps its stretch/grow sizing.
  if (node.layoutGrow > 0) base.stackChildPrimaryGrow = node.layoutGrow;
  // An absolutely positioned child ignores the auto-layout flow.
  if (node.layoutPosition === "absolute") base.stackPositioning = "ABSOLUTE";
  if (node.layoutAlign) {
    const alignSelf = ({ start: "MIN", center: "CENTER", end: "MAX", stretch: "STRETCH" })[node.layoutAlign];
    if (alignSelf) base.stackChildAlignSelf = alignSelf;
  }
  if (node.maskBase) {
    Object.assign(base, { mask: true, maskType: node.maskType === "luminance" ? "LUMINANCE" : node.maskType === "outline" ? "OUTLINE" : "ALPHA" });
    // Newer files carry the outline flag separately from the legacy enum.
    if (node.maskType === "outline") base.maskIsOutline = true;
  }
  if (isText) {
    const curve = node.textPath && figmaTextCurve(node);
    if (curve) base.size = { x: Math.max(1, node.width), y: Math.max(1, node.height) };
    // Fill the record in place, as for other kinds.
    base.type = "TEXT";
    base.fontSize = fontSize;
    base.fontName = { family: fontName.family, style: fontName.style, postscript: fontName.postscript ?? "" };
    base.textData = { characters: String(node.text ?? "") };
    base.textAlignHorizontal = ({ left: "LEFT", center: "CENTER", right: "RIGHT" })[curve?.align ?? node.align] ?? "LEFT";
    base.textAlignVertical = "TOP";
    base.textDecoration = node.underline ? "UNDERLINE" : "NONE";
    // The highlight band behind the glyphs is the native text background.
    if (node.highlight) base.backgroundPaints = solidPaints(node.highlight);
    base.textCase = ({ upper: "UPPER", lower: "LOWER", title: "TITLE" })[node.textCase] ?? "ORIGINAL";
    base.textAutoResize = node.boxWidth > 0 ? "HEIGHT" : "WIDTH_AND_HEIGHT";
    base.textUserLayoutVersion = 5;
    base.textExplicitLayoutVersion = 1;
    base.fontVersion = fontName.version ?? "";
    base.fontVariations = [];
    base.fontVariantCommonLigatures = true;
    base.fontVariantContextualLigatures = true;
    base.textBidiVersion = 1;
    base.textDecorationSkipInk = true;
    base.autoRename = true;
    base.textTracking = 0;
    base.lineHeight = { value: Math.max(0, node.lineHeight ?? 1.2) * 100, units: "PERCENT" };
    base.letterSpacing = { value: node.letterSpacing ?? 0, units: "PIXELS" };
    base.paragraphIndent = node.paragraphIndent ?? 0;
    base.paragraphSpacing = node.paragraphSpacing ?? 0;
    return Object.assign(base, curve ? nativeTextCurveFields(node, base.size, curve, blobs, encodeVectorNetwork) : nativeStraightTextFields(node, blobs));
  }
  if (node.kind === NODE_KIND.PATH) {
    const localPath = pathData({ ...node, x: 0, y: 0, rotation: 0, flipH: false, flipV: false });
    const contours = parseFigmaPathContours(localPath);
    if (contours.length === 0) throw new Error("fig-path-has-no-geometry");
    const commandsBlob = blobs.push({ bytes: encodeFigmaPath(localPath) }) - 1;
    const vectorNetworkBlob = blobs.push({ bytes: encodeVectorNetwork(contours) }) - 1;
    const hasFill = base.fillPaints.length > 0 && contours.some((contour) => contour.closed);
    return {
      ...base,
      type: "VECTOR",
      fillGeometry: hasFill
        ? [{ windingRule: node.fillRule === "evenodd" ? "ODD" : "NONZERO", commandsBlob, styleID: 0 }]
        : [],
      vectorData: {
        vectorNetworkBlob,
        normalizedSize: { x: Math.max(node.width, 1), y: Math.max(node.height, 1) },
        styleOverrideTable: [],
      },
    };
  }
  // base is fresh per layer: fill in the type instead of copying it once more.
  if (node.kind === NODE_KIND.GROUP) {
    const isFrame = node.isFrame === true || node.frame === true || node.containerType === "frame";
    base.type = isFrame ? "FRAME" : "GROUP";
    if (isFrame) Object.assign(base, { frameMaskDisabled: node.clipContent === false }, nativeCornerFields(node));
    return Object.assign(base, autoLayoutFields(isFrame ? node.autoLayout : null, schema));
  }
  if (node.kind === NODE_KIND.ELLIPSE) {
    base.type = "ELLIPSE";
    // A pie or ring keeps its native arc: start and sweep in radians, ratio 0-1.
    const sweep = Number.isFinite(node.arcSweep) ? Math.max(0.01, Math.min(360, node.arcSweep)) : 360;
    const inner = Math.max(0, Math.min(0.99, node.arcInnerRadius ?? 0));
    if (sweep !== 360 || inner > 0) {
      const start = (Number.isFinite(node.arcStart) ? node.arcStart : 0) * Math.PI / 180;
      base.arcData = { startingAngle: start, endingAngle: start + sweep * Math.PI / 180, innerRadius: inner };
    }
    return base;
  }
  const corners = nativeCornerFields(node);
  base.type = corners.cornerRadius ? "ROUNDED_RECTANGLE" : "RECTANGLE";
  return Object.assign(base, corners);
}

function encodeFigmaPath(path) {
  const tokens = path.match(/[A-Za-z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g) ?? [];
  const commandSizes = { M: 2, L: 2, Q: 4, C: 6, Z: 0 };
  const encoded = [];
  let index = 0;
  while (index < tokens.length) {
    const letter = tokens[index++].toUpperCase();
    const command = ({ Z: 0, M: 1, L: 2, Q: 3, C: 4 })[letter];
    const count = commandSizes[letter];
    if (command === undefined || count === undefined) throw new Error("fig-path-command-unsupported");
    encoded.push(command);
    for (let valueIndex = 0; valueIndex < count; valueIndex += 1) {
      if (index >= tokens.length || /^[A-Za-z]$/.test(tokens[index])) throw new Error("fig-path-command-incomplete");
      const buffer = new ArrayBuffer(4);
      new DataView(buffer).setFloat32(0, Number(tokens[index++]), true);
      const bytes = new Uint8Array(buffer);
      encoded.push(bytes[0], bytes[1], bytes[2], bytes[3]);
    }
  }
  return new Uint8Array(encoded);
}

function encodeVectorNetwork(contours, textStartSegment = -1) {
  const vertices = [];
  const segments = [];
  for (const contour of contours) {
    const start = vertices.length;
    // A long contour cannot be spread into push: it overflows the call stack.
    for (const anchor of contour.anchors) vertices.push(anchor);
    for (let index = 0; index < contour.anchors.length - 1; index += 1) {
      segments.push({ start: start + index, end: start + index + 1,
        startTangent: contour.anchors[index].out, endTangent: contour.anchors[index + 1].in });
    }
    if (contour.closed) {
      segments.push({ start: start + contour.anchors.length - 1, end: start,
        startTangent: contour.anchors.at(-1).out, endTangent: contour.anchors[0].in });
    }
  }
  const bytes = new Uint8Array(16 + vertices.length * 12 + segments.length * 28);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, vertices.length, true);
  view.setUint32(4, segments.length, true);
  view.setUint32(8, 0, true);
  view.setUint32(12, 0, true);
  let offset = 16;
  for (const vertex of vertices) {
    view.setFloat32(offset, vertex.x, true);
    view.setFloat32(offset + 4, vertex.y, true);
    view.setUint32(offset + 8, 0, true);
    offset += 12;
  }
  for (const [index, segment] of segments.entries()) {
    // The text-start style word directly precedes the marked segment's vertex index.
    if (index === textStartSegment) view.setUint32(offset - 4, 0x1ffffff, true);
    view.setUint32(offset, segment.start, true);
    view.setFloat32(offset + 4, segment.startTangent?.[0] ?? 0, true);
    view.setFloat32(offset + 8, segment.startTangent?.[1] ?? 0, true);
    view.setUint32(offset + 12, segment.end, true);
    view.setFloat32(offset + 16, segment.endTangent?.[0] ?? 0, true);
    view.setFloat32(offset + 20, segment.endTangent?.[1] ?? 0, true);
    view.setUint32(offset + 24, 0, true);
    offset += 28;
  }
  return bytes;
}

/** Enum values a schema definition declares, cached per schema. */
const enumNamesCache = new WeakMap();
function enumNames(schema, definitionName) {
  let perSchema = enumNamesCache.get(schema);
  if (!perSchema) {
    perSchema = new Map();
    enumNamesCache.set(schema, perSchema);
  }
  let names = perSchema.get(definitionName);
  if (!names) {
    names = new Set((schema?.definitions?.find((d) => d.name === definitionName)?.fields ?? []).map((field) => field.name));
    perSchema.set(definitionName, names);
  }
  return names;
}

function autoLayoutFields(layout, schema) {
  if (!layout) return {};
  const direction = layout.direction === "horizontal" ? "HORIZONTAL" : "VERTICAL";
  const padding = typeof layout.padding === "number"
    ? { top: layout.padding, right: layout.padding, bottom: layout.padding, left: layout.padding }
    : (layout.padding ?? {});
  // Older schemas lack SPACE_AROUND and STRETCH; fall back to the nearest value.
  const justifications = enumNames(schema, "StackJustify");
  // SPACE_EVENLY_CSS includes the outer gaps; the legacy SPACE_EVENLY does not.
  const wantedJustify = ({ start: "MIN", center: "CENTER", end: "MAX", "space-between": "SPACE_BETWEEN", "space-evenly": "SPACE_EVENLY_CSS", "space-around": "SPACE_AROUND" })[layout.justifyContent] ?? "MIN";
  const justify = justifications.size === 0 || justifications.has(wantedJustify) ? wantedJustify
    : ["SPACE_AROUND", "SPACE_EVENLY_CSS"].includes(wantedJustify) && justifications.has("SPACE_EVENLY") ? "SPACE_EVENLY" : "MIN";
  const alignments = enumNames(schema, "StackAlign");
  const wantedAlign = ({ start: "MIN", center: "CENTER", end: "MAX", stretch: "STRETCH", baseline: "BASELINE" })[layout.alignItems] ?? "MIN";
  const align = alignments.size === 0 || alignments.has(wantedAlign) ? wantedAlign : "MIN";
  const primaryMode = direction === "HORIZONTAL" ? layout.widthMode : layout.heightMode;
  const counterMode = direction === "HORIZONTAL" ? layout.heightMode : layout.widthMode;
  const sizing = (mode) => mode === "hug" ? "RESIZE_TO_FIT" : "FIXED";
  return {
    stackMode: direction,
    stackSpacing: layout.gap ?? 0,
    stackCounterSpacing: layout.crossGap ?? 0,
    stackPrimaryAlignItems: justify,
    stackCounterAlignItems: align,
    stackPrimarySizing: sizing(primaryMode),
    stackCounterSizing: sizing(counterMode),
    stackHorizontalPadding: padding.left ?? 0,
    stackVerticalPadding: padding.top ?? 0,
    stackPaddingRight: padding.right ?? 0,
    stackPaddingBottom: padding.bottom ?? 0,
    stackWrap: layout.wrap ? "WRAP" : "NO_WRAP",
  };
}

/** Blobs are referenced by index, so identical bytes are stored once. */
class BlobStore extends Array {
  #byContent = new Map();
  push(value) {
    const key = bytesToBase64(value.bytes ?? value);
    const at = this.#byContent.get(key);
    if (at !== undefined) return at + 1;
    const length = super.push(value);
    this.#byContent.set(key, length - 1);
    return length;
  }
}

function newOriginFileKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return bytesToBase64(bytes).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/**
 * Builds a container (`schema`, `version`, `message`) for one page. Children of
 * a group keep their absolute VOO position, converted to be relative to the frame.
 */
export function buildFigContainer(sceneDoc, template, { pageName = "Page 1", imageAssets = new Map() } = {}) {
  const nodes = sceneDoc?.nodes ?? [];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const childrenOf = new Map();
  for (const node of nodes) {
    if (!isWritable(node)) continue;
    const key = writtenParentId(node, byId) ?? "";
    const bucket = childrenOf.get(key);
    if (bucket) bucket.push(node);
    else childrenOf.set(key, [node]);
  }

  const layers = [];
  const blobs = new BlobStore();
  let nextLocalId = 1;
  const nextGuid = () => {
    const guid = { sessionID: LAYER_SESSION_ID, localID: nextLocalId };
    nextLocalId += 1;
    return guid;
  };
  // The editor paints a frame through a synthetic child; Figma keeps that paint on the frame.
  const frameBackgroundOf = (node) => node.kind === NODE_KIND.GROUP
    ? childrenOf.get(node.id)?.find((child) => child.isFrameBackground) : undefined;
  const withFramePaint = (node, background) => background ? { ...node,
    ...(background.fill !== undefined ? { fill: background.fill } : {}),
    // The paint's own sub-opacity and blend live beside the colour, so they must
    // move with it: fillsOf/strokePaintsOf read them off the frame they paint.
    ...(background.fillOpacity !== undefined ? { fillOpacity: background.fillOpacity } : {}),
    ...(background.fillBlendMode !== undefined ? { fillBlendMode: background.fillBlendMode } : {}),
    ...(background.fillHidden === true ? { fillHidden: true } : {}),
    ...(background.fills !== undefined ? { fills: background.fills } : {}),
    // An image background keeps its asset and sampling style, not just the data URL.
    ...(background.imageId ? { imageId: background.imageId,
      ...(background.imageScaleMode ? { imageScaleMode: background.imageScaleMode } : {}),
      ...(background.imageTransform ? { imageTransform: background.imageTransform } : {}),
      ...(background.imageTileScale ? { imageTileScale: background.imageTileScale } : {}),
      ...(background.imageRotation ? { imageRotation: background.imageRotation } : {}) } : {}),
    ...(background.stroke !== undefined ? { stroke: background.stroke } : {}),
    ...(background.strokeOpacity !== undefined ? { strokeOpacity: background.strokeOpacity } : {}),
    ...(background.strokeHidden === true ? { strokeHidden: true } : {}),
    ...(background.strokes !== undefined ? { strokes: background.strokes } : {}),
    ...(background.strokeWidth > 0 ? { strokeWidth: background.strokeWidth } : {}) } : node;
  const emitLayer = (node, parentGuid, position, frame) => {
    const guid = nextGuid();
    const layer = layerRecord({ guid, parentGuid, position, node: withFramePaint(node, frameBackgroundOf(node)),
      frame, imageAssets, blobs, schema: template.schema });
    layers.push(layer);
    if (node.kind === NODE_KIND.GROUP) emitChildren(node.id, guid, layer.type === "FRAME" ? node : frame);
    return guid;
  };
  const emitChildren = (parentKey, parentGuid, frame) => {
    // A frame's background is written as the frame's paint, not as a layer of its own.
    clipEntries(childrenOf.get(parentKey) ?? []).filter((entry) => !entry.node?.isFrameBackground).forEach((entry, index) => {
      if (!entry.group) {
        emitLayer(entry.node, parentGuid, positionKey(index), frame);
        return;
      }
      const groupGuid = nextGuid();
      const groupNode = { id: `clip-${entry.group.id}`, name: "Clip", kind: NODE_KIND.GROUP,
        x: entry.group.x ?? 0, y: entry.group.y ?? 0, width: entry.group.width ?? 1, height: entry.group.height ?? 1 };
      layers.push(layerRecord({ guid: groupGuid, parentGuid, position: positionKey(index), node: groupNode, frame, imageAssets, blobs, schema: template.schema }));
      [entry.group, ...entry.members].forEach((member, memberIndex) => {
        emitLayer(member, groupGuid, positionKey(memberIndex), frame);
      });
    });
  };
  emitChildren("", CANVAS_GUID, null);

  const background = parseHexColor(sceneDoc?.backgroundColor) ?? { r: 1, g: 1, b: 1, a: 1 };
  const document = {
    guid: DOCUMENT_GUID,
    phase: "CREATED",
    type: "DOCUMENT",
    name: "Document",
    visible: true,
    opacity: 1,
    transform: IDENTITY,
    documentColorProfile: "SRGB",
  };
  const canvas = {
    guid: CANVAS_GUID,
    phase: "CREATED",
    parentIndex: { guid: DOCUMENT_GUID, position: "!" },
    type: "CANVAS",
    name: pageName,
    visible: true,
    opacity: 1,
    transform: IDENTITY,
    backgroundOpacity: 1,
    backgroundColor: background,
    strokeWeight: 0,
    strokeAlign: "CENTER",
    strokeJoin: "BEVEL",
    // Ruler guides belong to the page; the native record is on the canvas.
    ...(Array.isArray(sceneDoc?.guides) && sceneDoc.guides.length
      ? { guides: sceneDoc.guides.filter((guide) => Number.isFinite(guide.pos))
        .map((guide) => ({ axis: guide.type === "v" ? "X" : "Y", offset: guide.pos })) }
      : {}),
  };

  return {
    version: template.version,
    schema: template.schema,
    message: {
      type: "NODE_CHANGES",
      sessionID: 0,
      ackID: 0,
      originFileKey: newOriginFileKey(),
      nodeChanges: [document, canvas, ...layers],
      blobs,
      nodeChangeOrder: "GUID",
    },
  };
}

import { applyFigmaNodeProperties } from "./figma-node-properties.js";
import { applyFigmaGeometry, figmaRootBounds } from "./figma-node-transform.js";
import { figmaObject as asObject, figmaArray as asArray, figmaNumber as asNumber, figmaString as asString, figmaHashHex as hashHex } from "./figma-value.js";
import { createImageNode, NEUTRAL_ADJUSTMENTS, isNeutralAdjustments } from "../editor/scene_doc_factory.js";
import { createEllipseNode, createRectNode } from "../editor/scene_model_node_builders.js";
import { createGroupNode } from "../editor/scene_model_groups.js";
import { NODE_KIND } from "../editor/scene_model_core.js";
import { createTextNode } from "../editor/scene_model_text_effects.js";
import { figmaVectorRegions } from "./figma-vector-regions.js";
import { vectorToPenNode } from "./figma-path-nodes.js";
import { captureNativeText, editableFigmaTextPath } from "./figma-text-path.js";
import { isFigmaFontAvailable, textStyleOf } from "./figma-text.js";
import { textOutlinePath } from "./figma-glyph-outline.js";
import { importedTextSignature } from "../editor/imported-text-cache.js";
import { blendModeOf, effectsOf } from "./figma-effects.js";
import { imageBytesToDataUrl } from "./fig-file.js";
import { CONTAINER_TYPES, VECTOR_TYPES, RECT_TYPES, ELLIPSE_TYPES } from "./figma-node-types.js";
import { fillPaintsOf, solidPaintHex, gradientPaintFill, imagePaint, imageFilterAdjustments } from "./figma-scene-paints.js";
import { figmaImagePaint } from "./figma-image-paint.js";

/** A native image stroke paint, in the editor's stroke fields. */
function imageStrokeOf(raw, ctx) {
  const paint = imagePaint(raw.strokePaints);
  if (!paint || !(asNumber(raw.strokeWeight) > 0)) return null;
  const hash = hashHex(asObject(paint.image)?.hash);
  if (!hash || !ctx.imageHashes.has(hash)) return null;
  const imageId = `img-${hash}`;
  let stroke = "transparent";
  if (!ctx.externalAssets) {
    const bytes = ctx.images.get(hash);
    if (!bytes) return null;
    ctx.assets[imageId] = imageBytesToDataUrl(bytes);
    stroke = ctx.assets[imageId];
  }
  const mapped = figmaImagePaint(paint);
  return {
    stroke,
    strokeImageId: imageId,
    strokeWidth: asNumber(raw.strokeWeight),
    strokeImageScaleMode: mapped.imageScaleMode,
    ...(mapped.imageTransform ? { strokeImageTransform: mapped.imageTransform } : {}),
    ...(mapped.imageTileScale ? { strokeImageTileScale: mapped.imageTileScale } : {}),
    ...(mapped.imageRotation ? { strokeImageRotation: mapped.imageRotation } : {}),
  };
}

function applyCommon(node, ctx, layer) {
  applyFigmaGeometry(node, layer);
  const outlinedStroke = VECTOR_TYPES.has(node.type) && asArray(node.raw.strokeGeometry).length > 0;
  applyFigmaNodeProperties(node.raw, layer, { outlinedStroke, ctx });
  const opacity = asNumber(node.raw.opacity, 1);
  if (opacity < 1) layer.opacity = Math.max(0, opacity);
  if (node.raw.visible === false) layer.visible = false;
  layer.blendMode = blendModeOf(node.raw);
  // Per-layer layout grids have no editor counterpart.
  if (asArray(node.raw.layoutGrids).length > 0) note(ctx, "layout-grids-dropped");
  // The editor models neither a hyperlink nor prototype interactions.
  if (node.raw.hyperlink) note(ctx, "hyperlink-dropped");
  if (asArray(node.raw.prototypeInteractions).length > 0) note(ctx, "interactions-dropped");
  if (layer.kind !== NODE_KIND.GROUP && !(VECTOR_TYPES.has(node.type) && asArray(node.raw.strokeGeometry).length > 0 && asArray(node.raw.fillGeometry).length === 0)) {
    const paints = fillPaintsOf(node.raw, ctx);
    if (paints.length) {
      const first = paints.find((paint) => paint.visible) ?? paints[0];
      layer.fill = first.fill;
      layer.fillOpacity = first.opacity;
      layer.fillHidden = !first.visible;
      if (first.imageId) layer.imageId = first.imageId;
      if (first.imageScaleMode) {
        layer.imageScaleMode = first.imageScaleMode;
        if (first.imageTransform) layer.imageTransform = first.imageTransform;
        if (first.imageTileScale) layer.imageTileScale = first.imageTileScale;
        if (first.imageRotation) layer.imageRotation = first.imageRotation;
      }
      if (paints.length > 1) layer.fills = paints;
      else layer.fillBlendMode = first.blendMode;
    }
  }
  const { effects, layerBlur, backgroundBlur, noise } = effectsOf(node.raw);
  if (effects) layer.effects = effects;
  // Text renders its own shadow field, so the first drop shadow belongs there
  // (and leaves the effect list, or the next export would write it twice).
  if (layer.kind === NODE_KIND.TEXT) {
    const firstShadow = effects?.shadows?.[0];
    if (firstShadow?.enabled) {
      layer.shadow = { enabled: true, color: shadowColorWithOpacity(firstShadow.color, firstShadow.opacity), blur: firstShadow.blur,
        offsetX: firstShadow.offsetX, offsetY: firstShadow.offsetY };
      const rest = effects.shadows.slice(1);
      if (rest.length) {
        effects.shadows = rest;
        effects.shadow = rest[0];
      } else {
        delete effects.shadows;
        delete effects.shadow;
        if (!Object.keys(effects).length) layer.effects = null;
      }
    }
  }
  if (layerBlur > 0) layer.layerBlur = layerBlur;
  if (backgroundBlur > 0) layer.backgroundBlur = backgroundBlur;
  if (noise) layer.noise = noise;
  // Reuse one frozen neutral record. Per-layer copies were 85% of the FIG
  // scene JSON and dominated the worker -> editor structured clone.
  if (isNeutralAdjustments(layer.adjustments)) layer.adjustments = NEUTRAL_ADJUSTMENTS;
  const filters = imageFilterAdjustments(node.raw);
  if (filters) layer.adjustments = filters;
  if (!outlinedStroke) {
    const imageStroke = imageStrokeOf(node.raw, ctx);
    if (imageStroke) Object.assign(layer, imageStroke);
  }
  return layer;
}

function noteFont(ctx, font) {
  const entry = ctx.fonts.get(font.family) ?? { family: font.family, styles: new Set(), count: 0 };
  entry.styles.add(font.style);
  entry.count += 1;
  ctx.fonts.set(font.family, entry);
}

function note(ctx, message) {
  ctx.warnings.set(message, (ctx.warnings.get(message) ?? 0) + 1);
}

/**
 * A native shadow's opacity folded into its colour. The editor's text-shadow
 * field has no opacity of its own, so dropping the native value would paint a
 * half-transparent shadow fully opaque.
 */
function shadowColorWithOpacity(color, opacity) {
  const alpha = Math.max(0, Math.min(1, (Number.isFinite(opacity) ? opacity : 100) / 100));
  if (alpha >= 1 || typeof color !== "string") return color;
  const match = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color);
  if (!match) return color;
  const current = match[2] ? parseInt(match[2], 16) / 255 : 1;
  return `#${match[1]}${Math.round(current * alpha * 255).toString(16).padStart(2, "0")}`;
}

/** A single painted leaf: text, image, ellipse or rectangle (approximations included). */
/** A single painted leaf: text, image, ellipse or rectangle (approximations included). */
function strokePaintsOf(raw) {
  const width = asNumber(raw.strokeWeight);
  if (!(width > 0)) return [];
  return asArray(raw.strokePaints).filter(Boolean).map((paint) => {
    // Opacity is kept on the paint entry, as the fill importer does. A hidden
    // paint keeps its colour so the editor can restore its hidden stroke.
    const stroke = solidPaintHex([{ ...paint, visible: true, opacity: 1 }]) ?? gradientPaintFill([{ ...paint, visible: true }]);
    if (!stroke) return null;
    return {
      stroke, strokeWidth: width, strokeOpacity: asNumber(paint.opacity, 1), visible: paint.visible !== false,
      ...(paint.blendMode && paint.blendMode !== "NORMAL" ? { blendMode: blendModeOf(paint) } : {}),
    };
  }).filter(Boolean);
}

/** The primary stroke's editor fields; a hidden native paint restores the hidden flag. */
function primaryStrokeFields(paint) {
  if (!paint) return {};
  return { stroke: paint.stroke, strokeWidth: paint.strokeWidth,
    ...(paint.strokeOpacity !== undefined ? { strokeOpacity: paint.strokeOpacity } : {}),
    ...(paint.visible === false ? { strokeHidden: true } : {}) };
}

function buildLeaf(node, box, ctx) {
  const fills = node.raw.fillPaints;
  const strokes = node.raw.strokePaints;
  if (node.type === "TEXT" || node.type === "TEXT_PATH") {
    const textData = asObject(node.raw.textData);
    const text = asString(textData?.characters);
    // The editor's text has one fill and no per-character runs.
    if (asArray(textData?.characterStyleIDs).length > 0 || asArray(textData?.styleOverrideTable).length > 0) {
      note(ctx, "text-styles-dropped");
    }
    // Nor a truncation mode: a truncated box is imported as a fixed box.
    if (node.raw.textAutoResize === "TRUNCATE" || asNumber(node.raw.maxLines) > 0) {
      note(ctx, "text-truncation-dropped");
    }
    // The editor has paragraph spacing but no first-line indent.
    if (asNumber(node.raw.paragraphIndent) > 0) note(ctx, "paragraph-indent-dropped");
    // Font features beyond the export defaults (ligatures on, no variations) have no field.
    const rawText = node.raw;
    const featureNames = ["fontVariantDiscretionaryLigatures", "fontVariantHistoricalLigatures", "fontVariantOrdinal", "fontVariantSlashedZero"];
    const numericFeatures = ["fontVariantNumericFigure", "fontVariantNumericSpacing", "fontVariantNumericFraction", "fontVariantCaps", "fontVariantPosition"];
    if (featureNames.some((name) => rawText[name] === true)
      || numericFeatures.some((name) => rawText[name] && rawText[name] !== "NORMAL")
      || rawText.fontVariantCommonLigatures === false || rawText.fontVariantContextualLigatures === false
      || asArray(rawText.fontVariations).length > 0 || (rawText.textBidiVersion !== undefined && rawText.textBidiVersion !== 1)) {
      note(ctx, "text-features-dropped");
    }
    // Text is always laid out from the top; there is no vertical align field.
    if (node.raw.textAlignVertical && node.raw.textAlignVertical !== "TOP") note(ctx, "text-vertical-align-dropped");
    // The editor has only an underline flag; other decorations have no field.
    if (node.raw.textDecoration && node.raw.textDecoration !== "NONE" && node.raw.textDecoration !== "UNDERLINE") {
      note(ctx, "text-decoration-dropped");
    }
    // Only left/center/right exist; justified text is imported as left.
    if (node.raw.textAlignHorizontal && !["LEFT", "CENTER", "RIGHT"].includes(node.raw.textAlignHorizontal)) {
      note(ctx, "text-align-dropped");
    }
    if (!text) {
      note(ctx, "text-content-missing");
      return null;
    }
    const fontSize = asNumber(node.raw.fontSize, 0) > 0 ? asNumber(node.raw.fontSize) : undefined;
    const style = textStyleOf(node.raw, fontSize);
    const curved = node.type === "TEXT_PATH";
    const textPath = curved ? editableFigmaTextPath(node.raw, ctx.blobs, style.align) : null;
    if (curved && !textPath) note(ctx, "text-path-geometry-unavailable");
    noteFont(ctx, style.figmaFont);
    // Keep text editable while preserving its original glyph appearance.
    // Decorations require separate native geometry and use editable layout.
    const { figmaFont, ...fields } = style;
    const decorated = node.raw.textDecoration === "UNDERLINE" ||
      asArray(node.raw.derivedTextData?.decorations).length > 0;
    const path = decorated ? "" : textOutlinePath(node.raw, ctx.blobs);
    const layer = applyCommon(node, ctx, {
      ...createTextNode({
        x: box.x,
        y: box.y,
        text,
        fill: solidPaintHex(fills) ?? "#000000",
        fontSize,
      }),
      ...fields,
      ...(path || textPath ? { width: box.width, height: box.height } : {}),
      ...(textPath ? { textPath } : {}),
      // A text stroke is painted by the text renderer for straight and curved text.
      ...(() => {
        const textStrokes = strokePaintsOf(node.raw);
        return {
          ...primaryStrokeFields(textStrokes[0]),
          ...(textStrokes.length > 1 ? { strokes: textStrokes } : {}),
        };
      })(),
      figmaFont,
      fontMissing: !isFigmaFontAvailable(figmaFont.family),
      name: node.name,
    });
    // A native text background is the editor's highlight band.
    const highlight = solidPaintHex(asArray(node.raw.backgroundPaints));
    if (highlight) layer.highlight = highlight;
    if (path) {
      const native = (!curved || textPath) && captureNativeText(node.raw, ctx.blobs, textPath, style.align);
      layer.figmaText = { path, width: box.width, height: box.height, originalFill: layer.fill,
        signature: importedTextSignature(layer), ...(native || { textData: structuredClone(node.raw.textData) }) };
    }
    return layer;
  }

  const image = imagePaint(fills);
  if (image && !VECTOR_TYPES.has(node.type) && node.type !== "ELLIPSE") {
    const hash = hashHex(asObject(image.image)?.hash);
    const bytes = hash && ctx.images.get(hash);
    if (hash && ctx.imageHashes.has(hash)) {
      const imageId = `img-${hash}`;
      if (!ctx.externalAssets) {
        if (!bytes) {
          note(ctx, "image-fill-missing");
          return null;
        }
        // One image can fill many layers; encode its data URL once per asset.
        ctx.assets[imageId] ??= imageBytesToDataUrl(bytes);
      }
      // An image layer keeps its stroke (and stacked strokes) like any leaf.
      const imageStrokes = strokePaintsOf(node.raw);
      return applyCommon(node, ctx, {
        ...createImageNode({ ...box, imageId, name: node.name }),
        ...primaryStrokeFields(imageStrokes[0]),
        ...(imageStrokes.length > 1 ? { strokes: imageStrokes } : {}),
      });
    }
    note(ctx, "image-fill-missing");
  }

  if (VECTOR_TYPES.has(node.type)) {
    const pen = vectorToPenNode(node.raw, box, ctx.blobs, vectorColors(node.raw));
    if (pen) {
      // A path keeps its stacked strokes like any leaf; an outlined stroke is
      // already baked into the geometry, so it is not added again.
      const outlined = asArray(node.raw.strokeGeometry).length > 0;
      const pathStrokes = outlined ? [] : strokePaintsOf(node.raw);
      const primary = pathStrokes[0];
      return applyCommon(node, ctx, {
        ...pen, name: node.name,
        ...(primary && (!pen.stroke || pen.stroke === "transparent") ? primaryStrokeFields(primary) : {}),
        ...(pathStrokes.length > 1 ? { strokes: pathStrokes } : {}),
      });
    }
    note(ctx, `approximated:${node.type}`);
  }

  const fill = solidPaintHex(fills) ?? gradientPaintFill(fills) ?? "transparent";
  // Keep every visible stroke paint, not just the first solid one: Figma
  // stacks strokes, and they may be gradients or carry their own blend mode.
  const strokePaints = strokePaintsOf(node.raw);
  const strokeColor = strokePaints[0]?.stroke ?? null;
  const stroke = strokeColor ?? "transparent";
  const strokeWidth = strokeColor && asNumber(node.raw.strokeWeight) > 0 ? asNumber(node.raw.strokeWeight) : 0;
  // The first paint's opacity is the primary stroke's, as with the fill list.
  const strokeOpacity = strokePaints[0]?.strokeOpacity;
  const strokeHidden = strokePaints[0]?.visible === false ? { strokeHidden: true } : {};
  const layered = strokePaints.length > 1 ? { strokes: strokePaints } : {};

  if (ELLIPSE_TYPES.has(node.type)) {
    return applyCommon(node, ctx, { ...createEllipseNode({ ...box, fill, stroke, strokeWidth }), ...(strokeOpacity !== undefined ? { strokeOpacity } : {}), ...strokeHidden, ...layered, name: node.name });
  }

  if (!RECT_TYPES.has(node.type) && !CONTAINER_TYPES.has(node.type) && !VECTOR_TYPES.has(node.type)) {
    note(ctx, `approximated:${node.type}`);
  }
  const rect = createRectNode({ ...box, fill, stroke, strokeWidth });
  const radius = asNumber(node.raw.cornerRadius);
  if (radius > 0) rect.cornerRadius = radius;
  return applyCommon(node, ctx, { ...rect, ...(strokeOpacity !== undefined ? { strokeOpacity } : {}), ...strokeHidden, ...layered, name: node.name });
}

/**
 * Colours for a decoded vector. Geometry that already carries Figma's stroke
 * outline is one filled region: a stroke-only outline takes the stroke colour,
 * a filled shape keeps its fill colour.
 */
function vectorColors(raw) {
  const fillColor = solidPaintHex(raw.fillPaints) ?? gradientPaintFill(raw.fillPaints);
  const strokeColor = solidPaintHex(raw.strokePaints);
  const hasFill = asArray(raw.fillGeometry).length > 0;
  const hasOutline = asArray(raw.strokeGeometry).length > 0;
  if (hasOutline) {
    const color = hasFill ? fillColor ?? strokeColor : strokeColor ?? fillColor;
    return { fill: color ?? "transparent", stroke: "transparent", strokeWidth: 0 };
  }
  return {
    fill: fillColor ?? "transparent",
    stroke: strokeColor ?? "transparent",
    strokeWidth: strokeColor && asNumber(raw.strokeWeight) > 0 ? asNumber(raw.strokeWeight) : 0,
  };
}

function hasOwnPaint(node) {
  return gradientPaintFill(node.raw.fillPaints) !== null || solidPaintHex(node.raw.fillPaints) !== null || solidPaintHex(node.raw.strokePaints) !== null || imagePaint(node.raw.fillPaints) !== null || imagePaint(node.raw.strokePaints) !== null;
}

function isFrameContainer(type) {
  return (
    type === "FRAME" ||
    type === "COMPONENT" ||
    type === "COMPONENT_SET" ||
    type === "INSTANCE" ||
    type === "SECTION" ||
    type === "SYMBOL"
  );
}

/**
 * Emits one node and its subtree into `out`, preserving Frame vs Group semantics
 * and full multi-level container nesting. `originX/Y` is the coordinate origin
 * of the node's parent space; `parentId` links to a parent Frame or Group.
 */
/**
 * A Figma mask is a node flagged `mask: true`. Frames and groups are masks too:
 * their rendered subtree supplies the alpha, so a frame holding an image masks
 * with that image. A frame's own `maskType`/`clipContent` stays a clip of its
 * children, which the editor already does.
 */
function isMaskNode(node) {
  return node.raw.mask === true;
}

/**
 * Emits a container's children in stacking order. A Figma mask clips the
 * siblings above it (up to the next mask), and the editor's `clipTo` needs its
 * clip base below the layers it clips, which is the order Figma already gives.
 * Each covered sibling therefore points `clipTo` at the mask.
 */
export function emitChildren(children, originX, originY, parentId, out, ctx, emit = emitNode) {
  let activeMask = null;
  for (const child of children) {
    if (isMaskNode(child)) {
      const before = out.length;
      emit(child, originX, originY, parentId, out, ctx);
      activeMask = out[before] ?? null;
      if (activeMask) {
        activeMask.maskBase = true;
        // NodeChange.maskType is the MaskType enum: ALPHA, OUTLINE, LUMINANCE.
        if (child.raw.maskIsOutline === true) activeMask.maskType = "outline";
        else if (child.raw.maskType === "LUMINANCE") activeMask.maskType = "luminance";
        else if (child.raw.maskType === "OUTLINE") activeMask.maskType = "outline";
        note(ctx, "mask-applied");
      }
      continue;
    }
    const before = out.length;
    emit(child, originX, originY, parentId, out, ctx);
    if (!activeMask) continue;
    for (const emitted of out.slice(before)) {
      // Mask the sibling as one composite. Per-child clipping would apply a
      // partial alpha repeatedly to overlapping regions and replace nested masks.
      if (emitted.parentId === parentId) emitted.clipTo = activeMask.id;
    }
  }
}

function emitNode(node, originX, originY, parentId, out, ctx) {
  const absX = originX + node.x;
  const absY = originY + node.y;
  const box = { x: absX, y: absY, width: node.w, height: node.h };
  node.mappingOffset = { x: originX, y: originY };
  const childOriginX = originX, childOriginY = originY;

  if (CONTAINER_TYPES.has(node.type) && node.children.length > 0) {
    const isFrame = isFrameContainer(node.type);
    const group = applyCommon(node, ctx, {
      ...createGroupNode({ ...box, parentId: parentId ?? null }),
      name: node.name,
      isFrame,
      frame: isFrame,
      containerType: isFrame ? "frame" : "group",
      ...(isFrame && asNumber(node.raw.cornerRadius) > 0 ? { cornerRadius: asNumber(node.raw.cornerRadius) } : {}),
      ...(isFrame ? { clipContent: typeof node.raw.clipContent === "boolean" ? node.raw.clipContent : node.type !== "SECTION" && node.raw.frameMaskDisabled !== true } : {}),
    });
    out.push(group);
    if (hasOwnPaint(node)) {
      const painted = buildLeaf(node, box, ctx);
      if (painted) {
        out.push({
          ...painted,
          parentId: group.id,
          name: isFrame ? `${node.name} Background` : node.name,
          isFrameBackground: isFrame,
        });
      }
    }
    emitChildren(node.children, childOriginX, childOriginY, group.id, out, ctx);
    return;
  }

  if (CONTAINER_TYPES.has(node.type)) {
    const isFrame = isFrameContainer(node.type);
    const group = applyCommon(node, ctx, {
      ...createGroupNode({ ...box, parentId: parentId ?? null }),
      name: node.name,
      isFrame,
      frame: isFrame,
      containerType: isFrame ? "frame" : "group",
      ...(isFrame && asNumber(node.raw.cornerRadius) > 0 ? { cornerRadius: asNumber(node.raw.cornerRadius) } : {}),
      ...(isFrame ? { clipContent: typeof node.raw.clipContent === "boolean" ? node.raw.clipContent : node.type !== "SECTION" && node.raw.frameMaskDisabled !== true } : {}),
    });
    out.push(group);
    if (hasOwnPaint(node)) {
      const painted = buildLeaf(node, box, ctx);
      if (painted) {
        out.push({
          ...painted,
          parentId: group.id,
          name: isFrame ? `${node.name} Background` : node.name,
          isFrameBackground: isFrame,
        });
      }
    }
    return;
  }

  // A type this copy predates may still carry children; keep the node and say
  // they were dropped instead of losing them silently.
  if (node.children.length > 0) note(ctx, `unsupported-children:${node.type}`);
  const regions = figmaVectorRegions(node, box, ctx);
  if (regions) {
    if (regions.length === 1) {
      const { fields, pen } = regions[0];
      out.push(applyCommon({ ...node, raw: { ...node.raw, ...fields } }, ctx, { ...pen, parentId, name: node.name }));
      return;
    }
    const group = applyCommon(node, ctx, createGroupNode({ ...box, parentId, name: node.name }));
    out.push(group);
    for (const [index, { fields, pen }] of regions.entries()) {
      const name = node.name + " " + (index + 1);
      out.push(applyCommon({ ...node, raw: fields }, ctx, { ...pen, parentId: group.id, name }));
    }
    return;
  }
  const leaf = buildLeaf(node, box, ctx);
  if (!leaf) return;
  leaf.parentId = parentId ?? null;
  out.push(leaf);
}

/**
 * Emits one top-level object of a Figma page.
 * Keeps Frames as Frames and Groups as Groups, with all multi-level children
 * nested cleanly under their parentId rather than being flattened or forced into
 * an unwanted single wrapper. Symbol definitions put layers directly on the page.
 */
export function emitPageRoot(root, originX, originY, out, ctx) {
  if (root.type === "SYMBOL") {
    for (const child of root.children) {
      emitNode(child, originX, originY, null, out, ctx);
    }
    return;
  }
  emitNode(root, originX, originY, null, out, ctx);
}

export function canvasPage(roots, label, ctx, background = "transparent") {
  const { minX, minY, maxX, maxY } = figmaRootBounds(roots);
  const nodes = [];
  emitChildren(roots, -minX, -minY, null, nodes, ctx, (root, x, y, _parent, out, context) => emitPageRoot(root, x, y, out, context));
  return { label, width: maxX - minX, height: maxY - minY, nodes, left: minX, top: minY, background };
}

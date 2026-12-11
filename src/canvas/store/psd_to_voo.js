/**
 * PSD → `.voo` envelope: reads a Photoshop file and rebuilds it as an editor
 * design document, so opening a PSD goes through the same hydrate-and-load
 * path as opening a saved `.voo`.
 *
 * Mapping:
 *  - each pixel layer becomes an image node placed at its document position;
 *    its pixels travel as a PNG data URL in `images`, keyed by the node's imageId;
 *  - layer folders become group nodes whose members point back via `parentId`;
 *  - hidden flags, opacity and blend modes carry over.
 *
 * Uniform horizontal point type can be recovered from its native descriptor.
 * Complex text and smart objects fall back to their Photoshop pixels.
 *
 * ag-psd exposes the background first, matching the editor's paint order.
 */

import { editablePsdVectorShape, psdVectorMaskDataUrl } from "./psd-vector-shape.js";
import { editablePsdPointText } from "./psd-point-text.js";
import { readPsd } from "ag-psd";
import {
  createDocument,
  createImageNode,
  DEFAULT_BLEND_MODE,
} from "../editor/scene_doc_factory.js";
import { createAdjustmentNode } from "../editor/scene_model_node_builders.js";
import { createGroupNode } from "../editor/scene_model_groups.js";
import { BLEND_MODE_TO_PSD } from "../editor/psd_export.js";
import { VOO_FILE_FORMAT } from "../../../electron/voo_format.js";

const PSD_RGB_MODE = 3;
const PSD_TO_BLEND_MODE = Object.fromEntries(
  Object.entries(BLEND_MODE_TO_PSD).map(([mode, psdName]) => [psdName, mode]),
);

/** Pixel layers without a bitmap are skipped rather than placed as empty boxes. */
function hasPixels(layer) {
  const pixels = layer.imageData;
  return Boolean(pixels && pixels.width > 0 && pixels.height > 0);
}

// Match ag-psd's display conversion for the editor's 8-bit canvas. Floating
// point RGB is linear light. Alpha and mask coverage are always linear.
function displayBytes(data) {
  if (data instanceof Uint8ClampedArray) return data;
  if (data instanceof Uint8Array) return new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
  if (data instanceof Uint16Array) return Uint8ClampedArray.from(data, value => value >>> 8);
  if (data instanceof Float32Array) return Uint8ClampedArray.from(data, (value, i) =>
    Math.round(255 * (i % 4 === 3 ? value : Math.pow(Math.max(0, value), 1 / 2.2))));
  throw new Error("psd-unsupported-pixel-depth");
}

/** PNG data URL from ag-psd pixel data. Needs a DOM canvas, as the editor does. */
export function pixelsToPngDataUrl({ width, height, data }) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("psd-canvas-unavailable");
  context.putImageData(new ImageData(displayBytes(data), width, height), 0, 0);
  return canvas.toDataURL("image/png");
}

/** Translate the PSD grayscale channel into a layer-sized editable alpha matte. */
function importPixelMask(layer, assets, documentSize) {
  const mask = layer.mask;
  if (!mask || mask.disabled) {
    const vectorMask = psdVectorMaskDataUrl(layer);
    if (!vectorMask) return null;
    const id = `mask-${crypto.randomUUID()}`;
    assets[id] = vectorMask;
    return id;
  }
  const { width, height } = documentSize ?? layer.imageData;
  const channel = mask.imageData;
  const layerX = layer.left ?? 0, layerY = layer.top ?? 0;
  const docX = (mask.left ?? 0) + (mask.positionRelativeToLayer ? layerX : 0);
  const docY = (mask.top ?? 0) + (mask.positionRelativeToLayer ? layerY : 0);
  const left = documentSize ? docX : docX - layerX;
  const top = documentSize ? docY : docY - layerY;
  const density = mask.userMaskDensity ?? 1;
  const maskScale = channel?.data instanceof Float32Array ? 255 : channel?.data instanceof Uint16Array ? 1 / 257 : 1;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) {
    const my = y - top;
    for (let x = 0; x < width; x++) {
      const mx = x - left;
      const inside = channel && mx >= 0 && my >= 0 && mx < channel.width && my < channel.height;
      const coverage = inside ? channel.data[(my * channel.width + mx) * 4] * maskScale : mask.defaultColor ?? 0;
      data[(y * width + x) * 4 + 3] = 255 - (255 - coverage) * density;
    }
  }
  const id = `mask-${crypto.randomUUID()}`;
  assets[id] = pixelsToPngDataUrl({ width, height, data });
  return id;
}

function baseLayerFields(layer) {
  return {
    visible: !layer.hidden,
    opacity: typeof layer.opacity === "number" ? layer.opacity : 1,
    blendMode: PSD_TO_BLEND_MODE[layer.blendMode] ?? DEFAULT_BLEND_MODE,
  };
}

/** Native adjustment layers operate on the backdrop and use document-space masks. */
function editableAdjustment(layer, psd, assets, clipBase) {
  const adj = layer.adjustment;
  if (!adj || psd.colorMode !== PSD_RGB_MODE || (layer.clipping && !clipBase) || layer.vectorMask || layer.effects) return null;
  const kind = { "brightness/contrast": "brightness", "hue/saturation": "hue", invert: "invert" }[adj.type];
  if (!kind) return null;
  if (kind === "hue" && ["reds", "yellows", "greens", "cyans", "blues", "magentas"].some(
    range => adj[range]?.hue || adj[range]?.saturation || adj[range]?.lightness)) return null;
  const brightness = adj.brightness ?? 0, contrast = adj.contrast ?? 0;
  if (adj.useLegacy || adj.labColorOnly || adj.auto || (adj.meanValue ?? 127) !== 127 ||
    Math.abs(brightness) > 100 || Math.abs(contrast) > 100) return null;
  const node = createAdjustmentNode({ width: psd.width, height: psd.height,
    name: layer.name || "Adjustment", adjustmentKind: kind });
  Object.assign(node, baseLayerFields(layer));
  // Adjustments start from a shared frozen default, so each edit copies its branch.
  const setChannel = (field, patch) => {
    node.adjustments = {
      ...node.adjustments,
      [field]: { ...node.adjustments[field], ...patch },
    };
  };
  if (kind === "invert") setChannel("invert", { enabled: true });
  else if (kind === "hue") {
    for (const field of ["hue", "saturation", "lightness"]) setChannel(field, { value: adj.master?.[field] ?? 0 });
  } else {
    setChannel("brightness", { value: brightness });
    setChannel("contrast", { value: contrast });
  }
  if (layer.clipping) node.clipTo = clipBase.id;
  node.maskId = importPixelMask(layer, assets, psd);
  return node;
}

/**
 * Turns one layer (and, for folders, its children) into flat editor nodes.
 * `out` collects nodes in paint order; `assets` collects PNGs.
 * Returns the bounding box of what was produced, or null if nothing was.
 */
function collectLayer(layer, parentId, out, assets, psd, globalBackdrop = true, clipBase = null) {
  const name = layer.name || "Layer";

  if (Array.isArray(layer.children)) {
    const groupIndex = out.length;
    const group = {
      ...createGroupNode({ x: 0, y: 0, width: 0, height: 0, parentId }),
      ...baseLayerFields(layer),
      name,
    };
    out.push(group);
    const bounds = collectLayers(layer.children, group.id, out, assets, psd,
      globalBackdrop && layer.blendMode === "pass through" && !layer.clipping);
    if (!bounds) {
      out.splice(groupIndex, 1);
      return null;
    }
    Object.assign(group, bounds);
    return bounds;
  }

  const adjustment = (globalBackdrop || (layer.clipping && clipBase)) && editableAdjustment(layer, psd, assets, clipBase);
  if (adjustment) {
    if (parentId) adjustment.parentId = parentId;
    out.push(adjustment);
    return { x: 0, y: 0, width: psd.width, height: psd.height };
  }

  const editable = editablePsdPointText(layer) ?? editablePsdVectorShape(layer, psd.bitsPerChannel);
  if (editable) {
    out.push({ ...editable, ...baseLayerFields(layer), name, ...(parentId ? { parentId } : {}) });
    const { x, y, width, height } = editable;
    return { x, y, width, height };
  }

  if (!hasPixels(layer)) return null;

  const { width, height } = layer.imageData;
  const imageId = `img-${crypto.randomUUID()}`;
  assets[imageId] = pixelsToPngDataUrl(layer.imageData);
  const node = {
    ...createImageNode({
      x: layer.left ?? 0,
      y: layer.top ?? 0,
      width,
      height,
      imageId,
      name,
    }),
    ...baseLayerFields(layer),
    maskId: importPixelMask(layer, assets),
    ...(parentId ? { parentId } : {}),
  };
  if (node.maskId && layer.vectorMask && (!layer.mask || layer.mask.disabled)) {
    // Brush edits persist a fresh matte asset. Keep the original knots for PSD
    // round trips while this matte, image mapping and geometry still match.
    node.psdVectorMask = { imageId, maskId: node.maskId, x: node.x, y: node.y, width, height,
      descriptor: layer.vectorMask };
  }
  out.push(node);
  return { x: node.x, y: node.y, width, height };
}

/**
 * Walks a layer list and returns the union box of everything it produced.
 * Groups use the same box (`x/y/width/height`) so the layers panel can show them.
 */
function collectLayers(layers, parentId, out, assets, psd, globalBackdrop = true) {
  let box = null, clipBase = null;
  for (const layer of layers) {
    const index = out.length;
    const childBox = collectLayer(layer, parentId, out, assets, psd, globalBackdrop, clipBase);
    const node = out[index];
    if (!layer.clipping) {
      clipBase = node && node.kind !== "group" && node.kind !== "adjustment" ? node : null;
    } else if (!node?.clipTo) {
      // A clipped bitmap or unsupported descriptor breaks the modeled adjustment chain.
      clipBase = null;
    }
    if (!childBox) continue;
    box = box ? unionBox(box, childBox) : childBox;
  }
  return box;
}

function unionBox(a, b) {
  const left = Math.min(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const right = Math.max(a.x + a.width, b.x + b.width);
  const bottom = Math.max(a.y + a.height, b.y + b.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Parses PSD bytes into a v1 `.voo` envelope (`images` map, single design document).
 *
 * Throws when the bytes are not a readable PSD: a failed parse must surface to the
 * user rather than produce an empty canvas.
 */
export function psdBytesToVooFile(bytes) {
  const psd = readPsd(bytes, {
    useImageData: true,
    skipThumbnail: true,
  });
  if (!psd || !Number.isFinite(psd.width) || !Number.isFinite(psd.height)) {
    throw new Error("invalid-psd-file");
  }

  const images = {};

  const doc = createDocument(psd.width, psd.height, "transparent");
  doc.psdDepth = psd.bitsPerChannel ?? 8;
  if (psd.children?.length) {
    collectLayers(psd.children, null, doc.nodes, images, psd);
  } else if (hasPixels(psd)) {
    collectLayer({ name: "Background", imageData: psd.imageData }, null, doc.nodes, images, psd);
  }

  return {
    format: VOO_FILE_FORMAT,
    version: 1,
    document: doc,
    images,
    assets: images,
  };
}

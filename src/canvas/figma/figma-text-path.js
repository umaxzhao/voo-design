import { decodeFigmaVectorNetwork } from "./figma-vector.js";
import { parseFigmaPathContours, closeContour } from "./figma-path-nodes.js";
import { buildPathCurveSegments, buildArcLengthLUT, normalizePathPoints } from "../editor/text_on_path.js";

import { bytesToBase64, base64ToBytes } from "../../shared/base64.js";
import { importedTextCache } from "../editor/imported-text-cache.js";

/** Map the saved segment and cubic parameter to the existing arc-distance control. */
export function editableFigmaTextPath(raw, blobs, align) {
  const start = raw.textPathStart;
  if (!Number.isFinite(start?.tValue) || start.tValue < 0 || start.tValue > 1) return null;
  const marker = { segment: 0 };
  const geometry = decodeFigmaVectorNetwork(raw, blobs, marker);
  if (!geometry) return null;
  const contours = parseFigmaPathContours(geometry);
  if (contours.length !== 1) return null;
  const { closed } = contours[0], points = closeContour(contours[0], false);
  const segments = buildPathCurveSegments(points, closed);
  if (!segments[marker.segment]) return null;
  const steps = 32;
  const { totalLength, samples } = buildArcLengthLUT(segments, steps);
  if (!(totalLength > 0)) return null;
  const position = (marker.segment + start.tValue) * steps;
  const before = samples[Math.floor(position)].distance, after = samples[Math.ceil(position)].distance;
  const anchor = before + (after - before) * (position % 1);
  const reverse = start.forward === false;
  const alignOrigin = align === "center" ? totalLength / 2 : align === "right" ? totalLength : 0;
  const startOffset = (reverse ? totalLength - anchor : anchor) - alignOrigin;
  if (startOffset < -500 || startOffset > 2000) return null;
  return { points, closed, reverse, startOffset, side: "top", coordinateSpace: "local" };
}

// Text runs and derived glyphs can both reference the file's binary blob table.
// Store only referenced blobs, and keep byte arrays portable through .voo JSON.
function mapNativeBlobs(value, remap) {
  if (value instanceof Uint8Array) return Array.from(value);
  if (Array.isArray(value)) return value.map(item => mapNativeBlobs(item, remap));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, field]) => [
    key, key.endsWith("Blob") && Number.isInteger(field) ? remap(field) : mapNativeBlobs(field, remap),
  ]));
}

/** Retain only the native bytes referenced by this editable text layer. */
export function captureNativeText(raw, blobs, textPath, align) {
  const copied = new Map(), encoded = [];
  let complete = true;
  const copy = index => {
    if (copied.has(index)) return copied.get(index);
    const bytes = blobs[index]?.bytes ?? blobs[index];
    if (!(bytes instanceof Uint8Array)) { complete = false; return null; }
    const local = encoded.push(bytesToBase64(bytes)) - 1;
    copied.set(index, local);
    return local;
  };
  const textData = mapNativeBlobs(raw.textData, copy);
  const source = { layout: mapNativeBlobs(raw.derivedTextData, copy), blobs: encoded };
  if (textPath) {
    source.vectorData = mapNativeBlobs(raw.vectorData, copy);
    source.start = raw.textPathStart;
    source.pathSignature = JSON.stringify([textPath, align]);
  } else if (raw.textAutoResize) source.textAutoResize = raw.textAutoResize;
  return complete ? { textData, [textPath ? "nativePath" : "nativeLayout"]: source } : null;
}

/** Convert an editable arc-distance start into Figma's segment marker and cubic parameter. */
export function figmaTextCurve(node) {
  const path = node.textPath, points = path?.points ?? path?.anchors;
  if (!Array.isArray(points) || points.length < 2 || path.side === "bottom" || path.baselineOffset ||
      node.baselineShift || node.direction === "vertical" ||
      points.some((p, i) => !Number.isFinite(p?.x) || !Number.isFinite(p.y) || (i > 0 && p.moveTo) ||
        (p.close && i < points.length - 1))) return null;
  const local = path.coordinateSpace === "local";
  if (!local && !(Number.isFinite(node.x) && Number.isFinite(node.y))) return null;
  const anchors = normalizePathPoints(points).map(p => ({
    x: p.x - (local ? 0 : node.x), y: p.y - (local ? 0 : node.y),
    in: p.in ? [p.in.x - p.x, p.in.y - p.y] : null, out: p.out ? [p.out.x - p.x, p.out.y - p.y] : null,
  }));
  const closed = Boolean(path.closed || points.at(-1).close);
  const steps = 32, { totalLength, samples } = buildArcLengthLUT(buildPathCurveSegments(anchors, closed), steps);
  if (!Number.isFinite(totalLength) || totalLength <= 0) return null;
  const align = path.align ?? node.align ?? "left";
  const alignOrigin = align === "center" ? totalLength / 2 : align === "right" ? totalLength : 0;
  const start = alignOrigin + (path.startOffset ?? 0), distance = path.reverse ? totalLength - start : start;
  if (!Number.isFinite(distance) || distance < 0 || distance > totalLength) return null;
  const end = Math.max(1, samples.findIndex(s => s.distance >= distance));
  const before = samples[end - 1].distance, span = samples[end].distance - before;
  const segment = Math.floor((end - 1) / steps);
  const tValue = ((end - 1) % steps + (span ? (distance - before) / span : 0)) / steps;
  return { contour: { anchors, closed }, align, segment, start: { tValue, forward: !path.reverse } };
}

export function canReuseNativePath(node, size, align) {
  const original = node.figmaText;
  return original?.width === size.x && original.height === size.y &&
    original.nativePath?.pathSignature === JSON.stringify([node.textPath, align]);
}

function copyTextBlobs(source, blobs) {
  const remapped = new Map();
  return index => {
    if (!remapped.has(index)) remapped.set(index, blobs.push({ bytes: base64ToBytes(source.blobs[index]) }) - 1);
    return remapped.get(index);
  };
}

function nativeGlyphFields(node, source, copy) {
  const textData = mapNativeBlobs(node.figmaText.textData, copy);
  if (node.figmaText.originalFill !== undefined && node.fill !== node.figmaText.originalFill) {
    for (const style of textData.styleOverrideTable ?? []) delete style.fillPaints;
  }
  return { textData, derivedTextData: mapNativeBlobs(source.layout, copy) };
}

export function nativeStraightTextFields(node, blobs) {
  const cache = importedTextCache(node), source = cache?.nativeLayout;
  if (node.textPath || !source || cache.width !== node.width || cache.height !== node.height) return {};
  return {
    size: { x: node.width, y: node.height },
    ...(source.textAutoResize ? { textAutoResize: source.textAutoResize } : {}),
    ...nativeGlyphFields(node, source, copyTextBlobs(source, blobs)),
  };
}

export function nativeTextCurveFields(node, size, curve, blobs, encodeNetwork) {
  const sameCurve = canReuseNativePath(node, size, curve.align);
  if (sameCurve) {
    const source = node.figmaText.nativePath, copy = copyTextBlobs(source, blobs);
    const fields = { type: "TEXT_PATH", textPathStart: source.start,
      vectorData: mapNativeBlobs(source.vectorData, copy) };
    if (importedTextCache(node)) {
      Object.assign(fields, nativeGlyphFields(node, source, copy));
    }
    return fields;
  }
  return {
    type: "TEXT_PATH", textPathStart: curve.start,
    vectorData: { vectorNetworkBlob: blobs.push({ bytes: encodeNetwork([curve.contour], curve.segment) }) - 1, normalizedSize: size },
  };
}

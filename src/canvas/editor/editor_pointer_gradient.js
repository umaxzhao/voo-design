/**
 * Gradient control point hit-testing, dragging, and rebuilding.
 *
 * Extracted from editor_pointer.js.
 */

import { nodeRect } from "./scene_model.js";
import {
  isCssGradient,
  parseGradient,
  formatGradient,
} from "../color_picker/gradient_fill.js";

/** The t of a point projected onto a segment, clamped to [0, 1]. */
export function projectOnSegment(point, line) {
  const dx = line.endX - line.startX;
  const dy = line.endY - line.startY;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return 0;
  const t =
    ((point.x - line.startX) * dx + (point.y - line.startY) * dy) / lengthSq;
  return Math.max(0, Math.min(1, t));
}

/** Distance from a point to a segment, in the segment's own units. */
export function pointToSegmentDistance(point, line) {
  const t = projectOnSegment(point, line);
  const px = line.startX + (line.endX - line.startX) * t;
  const py = line.startY + (line.endY - line.startY) * t;
  return Math.hypot(point.x - px, point.y - py);
}

/** Converts a CSS gradient angle (0deg = up, 90deg = right, 180deg = down) to unit vector. */
function cssAngleToUnit(angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { ux: Math.cos(rad), uy: Math.sin(rad) };
}

/** Converts a visual vector (dx, dy) in screen/doc pixels to a CSS angle in [0, 360). */
function visualVectorToCssAngle(dx, dy) {
  if (Math.hypot(dx, dy) < 1e-6) return 135;
  return Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360);
}

/** Rotates a point around a center by `angleDeg` degrees. */
export function rotatePointAround(point, center, angleDeg) {
  if (!angleDeg) return point;
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

function unrotatePointForBox(point, box, rotation) {
  if (!rotation) return point;
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  return rotatePointAround(point, center, -rotation);
}

/**
 * The gradient line of a node in unrotated document space, plus the normalized
 * percentage geometry it came from. Shared by hit-testing and chrome overlay so
 * drawn handles and grabbable handles always stay in lockstep across linear,
 * radial, angular, and diamond gradients.
 */
export function gradientLineGeometry(node, parsed) {
  const geom = parsed.geometry ?? {};
  const type = parsed.type;
  const angleDeg = Number.isFinite(parseFloat(parsed.angle)) ? parseFloat(parsed.angle) : 135;
  const width = Math.max(1, node.width || 1);
  const height = Math.max(1, node.height || 1);

  let startXPct;
  let startYPct;
  let endXPct;
  let endYPct;

  if (type === "radial" || type === "diamond") {
    const cx = geom.centerX ?? 50;
    const cy = geom.centerY ?? 50;
    const rx = (geom.width ?? 100) / 2;
    startXPct = cx;
    startYPct = cy;
    endXPct = cx + rx;
    endYPct = cy;
  } else if (type === "angular") {
    const cx = geom.centerX ?? 50;
    const cy = geom.centerY ?? 50;
    const { ux, uy } = cssAngleToUnit(angleDeg);
    startXPct = cx;
    startYPct = cy;
    endXPct = cx + ux * 50;
    endYPct = cy + uy * 50;
  } else if (
    geom.startX !== undefined &&
    geom.startY !== undefined &&
    geom.endX !== undefined &&
    geom.endY !== undefined
  ) {
    startXPct = geom.startX;
    startYPct = geom.startY;
    endXPct = geom.endX;
    endYPct = geom.endY;
  } else {
    const cx = geom.centerX ?? 50;
    const cy = geom.centerY ?? 50;
    const { ux, uy } = cssAngleToUnit(angleDeg);
    startXPct = cx - ux * 50;
    startYPct = cy - uy * 50;
    endXPct = cx + ux * 50;
    endYPct = cy + uy * 50;
  }

  const line = {
    startX: node.x + (startXPct / 100) * width,
    startY: node.y + (startYPct / 100) * height,
    endX: node.x + (endXPct / 100) * width,
    endY: node.y + (endYPct / 100) * height,
  };
  const geometry = {
    ...geom,
    startX: startXPct,
    startY: startYPct,
    endX: endXPct,
    endY: endYPct,
  };
  return { line, geometry };
}

/**
 * Rebuilds a gradient fill string after a stop, angle, or geometry edit.
 */
export function rebuildGradient(fill, { stops, geometry, angle } = {}) {
  const parsed = parseGradient(fill);
  if (!parsed || parsed.type === "solid") return fill;
  return formatGradient(
    parsed.type,
    angle ?? parsed.angle ?? "135deg",
    stops ?? parsed.stops,
    geometry ?? parsed.geometry,
  );
}

/**
 * Resolves the active gradient fill on a node. Prefers the first visible
 * gradient entry in `node.fills` (what the Figma-style fill stack writes and
 * the renderer paints) and falls back to the legacy `node.fill` string.
 */
export function nodeGradientFill(node) {
  if (!node) return null;
  if (Array.isArray(node.fills)) {
    const index = node.fills.findIndex(
      (paint) => paint && paint.visible !== false && isCssGradient(paint.fill),
    );
    if (index >= 0) {
      return { fill: node.fills[index].fill, fillIndex: index, fills: node.fills };
    }
    return null;
  }
  if (isCssGradient(node.fill)) {
    return { fill: node.fill, fillIndex: -1, fills: null };
  }
  return null;
}

/**
 * Builds the `updateNode` patch for a gradient drag so BOTH `node.fills` (used
 * by the Canvas2D multi-fill renderer) and the mirrored legacy `node.fill` stay
 * in sync.
 */
export function gradientFillPatch(gesture, nextFill) {
  if (Array.isArray(gesture?.fills) && gesture.fillIndex >= 0) {
    const nextFills = gesture.fills.map((paint, index) =>
      index === gesture.fillIndex ? { ...paint, fill: nextFill } : paint,
    );
    return {
      fills: nextFills,
      fill: nextFills[0]?.fill ?? nextFill,
    };
  }
  return { fill: nextFill };
}

/**
 * What a press on a gradient node grabbed, or null.
 *
 * Priority: the endpoints, then the stops, then the line itself.
 */
export function gradientControlGrab(node, point, grabRadius) {
  const active = nodeGradientFill(node);
  if (!active) return null;
  const parsed = parseGradient(active.fill);
  if (!parsed || parsed.type === "solid" || parsed.type === "mesh") return null;
  const box = nodeRect(node);
  const rotation = node.rotation ?? 0;
  const localPoint = unrotatePointForBox(point, box, rotation);
  const { line, geometry } = gradientLineGeometry(node, parsed);
  const base = {
    id: node.id,
    type: parsed.type,
    rotation,
    start: localPoint,
    box,
    line,
    geometry,
    stops: parsed.stops,
    fill: active.fill,
    fillIndex: active.fillIndex,
    fills: active.fills,
  };

  const startDist = Math.hypot(localPoint.x - line.startX, localPoint.y - line.startY);
  const endDist = Math.hypot(localPoint.x - line.endX, localPoint.y - line.endY);
  if (startDist <= grabRadius || endDist <= grabRadius) {
    return {
      ...base,
      kind: "gradientEndpoint",
      which: startDist <= endDist ? "start" : "end",
    };
  }
  for (let index = 0; index < (parsed.stops ?? []).length; index += 1) {
    const ratio = (parsed.stops[index].position ?? 0) / 100;
    const sx = line.startX + (line.endX - line.startX) * ratio;
    const sy = line.startY + (line.endY - line.startY) * ratio;
    if (Math.hypot(localPoint.x - sx, localPoint.y - sy) <= grabRadius + 2) {
      return { ...base, kind: "gradientStop", index };
    }
  }
  // The midpoint is the line's own centre handle: grabbing it translates the
  // whole gradient (position), while the endpoints change its angle.
  const midX = (line.startX + line.endX) / 2;
  const midY = (line.startY + line.endY) / 2;
  if (Math.hypot(localPoint.x - midX, localPoint.y - midY) <= grabRadius) {
    return { ...base, kind: "gradientLine", midpoint: true };
  }
  if (pointToSegmentDistance(localPoint, line) <= grabRadius) {
    return { ...base, kind: "gradientLine" };
  }
  return null;
}

/** Drags a stop along the gradient line: the new fill string. */
export function dragGradientStop(gesture, point) {
  const localPoint = unrotatePointForBox(point, gesture.box, gesture.rotation);
  const t = projectOnSegment(localPoint, gesture.line);
  const nextStops = (gesture.stops ?? []).map((stop, index) =>
    index === gesture.index ? { ...stop, position: Math.round(t * 100) } : stop,
  );
  return rebuildGradient(gesture.fill, { stops: nextStops });
}

const GRADIENT_EDGE_SNAP_PX = 8;
const GRADIENT_SNAP_ANCHORS = [0, 50, 100];

/**
 * Magnetically snaps a gradient endpoint's normalized percentage coordinates
 * to the shape's edges (0%, 100%), corners ((0|100, 0|100)), edge midpoints,
 * and center (50%) when within ~8 screen pixels.
 */
function snapAxisPct(pct, dimensionDoc, thresholdDoc) {
  if (!(dimensionDoc > 0) || !(thresholdDoc > 0)) return pct;
  const maxThresh = Math.min(thresholdDoc, dimensionDoc * 0.25);
  const posDoc = (pct / 100) * dimensionDoc;
  let bestPct = pct;
  let bestDist = maxThresh + 1;
  for (const anchor of GRADIENT_SNAP_ANCHORS) {
    const anchorDoc = (anchor / 100) * dimensionDoc;
    const dist = Math.abs(posDoc - anchorDoc);
    if (dist <= maxThresh && dist < bestDist) {
      bestDist = dist;
      bestPct = anchor;
    }
  }
  return bestPct;
}

/**
 * Drags one endpoint of the direction line: the new fill string.
 *
 * Updates BOTH the explicit line geometry AND the CSS angle / radial center &
 * radius so every renderer (Canvas 2D, Skia, CSS swatch, and export) stays in
 * sync immediately. Magnetically snaps endpoints to shape edges, corners, and
 * midpoints unless disabled (`edgeSnap: false`).
 */
export function dragGradientEndpoint(
  gesture,
  point,
  snap = false,
  { zoom = 1, edgeSnap = true } = {},
) {
  const { box } = gesture;
  const localPoint = unrotatePointForBox(point, box, gesture.rotation);
  const localX = ((localPoint.x - box.x) / Math.max(1, box.width)) * 100;
  const localY = ((localPoint.y - box.y) / Math.max(1, box.height)) * 100;
  const isStart = gesture.which === "start";
  const fixedX = isStart ? gesture.geometry.endX : gesture.geometry.startX;
  const fixedY = isStart ? gesture.geometry.endY : gesture.geometry.startY;

  let nextX = localX;
  let nextY = localY;
  if (snap) {
    const dx = localX - fixedX;
    const dy = localY - fixedY;
    const visualDx = (dx / 100) * box.width;
    const visualDy = (dy / 100) * box.height;
    const magnitude = Math.hypot(visualDx, visualDy);
    if (magnitude > 1e-6) {
      const step = Math.PI / 12; // 15°
      const snappedAngle =
        Math.round(Math.atan2(visualDy, visualDx) / step) * step;
      nextX =
        fixedX +
        ((magnitude * Math.cos(snappedAngle)) / Math.max(1, box.width)) * 100;
      nextY =
        fixedY +
        ((magnitude * Math.sin(snappedAngle)) / Math.max(1, box.height)) * 100;
    }
  } else if (edgeSnap) {
    const thresholdDoc = GRADIENT_EDGE_SNAP_PX / Math.max(0.1, zoom || 1);
    nextX = snapAxisPct(nextX, box.width, thresholdDoc);
    nextY = snapAxisPct(nextY, box.height, thresholdDoc);
  }

  const type = gesture.type || parseGradient(gesture.fill)?.type || "linear";
  if (type === "radial" || type === "diamond") {
    const geometry = { ...gesture.geometry };
    if (isStart) {
      geometry.centerX = nextX;
      geometry.centerY = nextY;
    } else {
      const cx = gesture.geometry.centerX ?? gesture.geometry.startX ?? 50;
      const cy = gesture.geometry.centerY ?? gesture.geometry.startY ?? 50;
      const radiusPct = Math.max(2, Math.hypot(nextX - cx, nextY - cy));
      geometry.centerX = cx;
      geometry.centerY = cy;
      geometry.width = Math.round(radiusPct * 2 * 100) / 100;
      geometry.height = geometry.width;
    }
    return rebuildGradient(gesture.fill, { geometry });
  }

  if (type === "angular") {
    const geometry = { ...gesture.geometry };
    if (isStart) {
      geometry.centerX = nextX;
      geometry.centerY = nextY;
      return rebuildGradient(gesture.fill, { geometry });
    }
    const cx = gesture.geometry.centerX ?? gesture.geometry.startX ?? 50;
    const cy = gesture.geometry.centerY ?? gesture.geometry.startY ?? 50;
    const visualDx = ((nextX - cx) / 100) * box.width;
    const visualDy = ((nextY - cy) / 100) * box.height;
    const nextAngle = `${visualVectorToCssAngle(visualDx, visualDy)}deg`;
    return rebuildGradient(gesture.fill, { geometry, angle: nextAngle });
  }

  const geometry = { ...gesture.geometry };
  if (isStart) {
    geometry.startX = nextX;
    geometry.startY = nextY;
  } else {
    geometry.endX = nextX;
    geometry.endY = nextY;
  }
  const visualDx = ((geometry.endX - geometry.startX) / 100) * box.width;
  const visualDy = ((geometry.endY - geometry.startY) / 100) * box.height;
  const nextAngle = `${visualVectorToCssAngle(visualDx, visualDy)}deg`;
  return rebuildGradient(gesture.fill, { geometry, angle: nextAngle });
}

/** Drags the line itself: both endpoints (or center) translate together. */
export function dragGradientLine(gesture, point) {
  const localPoint = unrotatePointForBox(point, gesture.box, gesture.rotation);
  const dx = localPoint.x - gesture.start.x;
  const dy = localPoint.y - gesture.start.y;
  const { box } = gesture;
  const dxPct = (dx / Math.max(1, box.width)) * 100;
  const dyPct = (dy / Math.max(1, box.height)) * 100;
  const type = gesture.type || parseGradient(gesture.fill)?.type || "linear";
  if (type === "radial" || type === "diamond" || type === "angular") {
    const cx = (gesture.geometry.centerX ?? gesture.geometry.startX ?? 50) + dxPct;
    const cy = (gesture.geometry.centerY ?? gesture.geometry.startY ?? 50) + dyPct;
    return rebuildGradient(gesture.fill, {
      geometry: { ...gesture.geometry, centerX: cx, centerY: cy },
    });
  }
  const geometry = {
    ...gesture.geometry,
    startX: gesture.geometry.startX + dxPct,
    startY: gesture.geometry.startY + dyPct,
    endX: gesture.geometry.endX + dxPct,
    endY: gesture.geometry.endY + dyPct,
  };
  return rebuildGradient(gesture.fill, { geometry });
}

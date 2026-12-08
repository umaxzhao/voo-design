// Stage selection outlines, bounding handles, and gradient control overlays.

import { paintSizeLabel } from "./chrome_selection_size.js";
import { isFrameSelectionBoundary } from "./frame-selection-unit.js";
import { TOOL } from "./editor_constants.js";
import { REGION_COLOR } from "./scene_model_core.js";
import { NODE_KIND } from "./scene_model.js";
import {
  combinedBounds,
  handlePoints,
  nodeAABB,
  nodeCorners,
  rectCornerRadiusHandles,
  rotationHandleGeometry,
  selectionHandlePoints,
} from "./scene_geometry.js";
import { parseGradient } from "../color_picker/gradient_fill.js";
import { gradientLineGeometry, nodeGradientFill, rotatePointAround } from "./editor_pointer_gradient.js";
import { absolutePathEndpoints, isEndpointEditable } from "./shape_geometry.js";
import { HANDLE_SIZE, SELECTION_COLOR } from "./render_nodes.js";
import { getBotSelectionAccent } from "./chrome-agent-feedback.js";
import { roundRectPath } from "./render_basic_shapes.js";
import { docToScreenPoint, docToScreenRect } from "./chrome_coords.js";
import {
  drawDistortMeshChrome,
  drawPerspectiveWarpChrome,
  drawPuppetWarpChrome,
} from "./chrome_warp.js";

/** Selection chrome stays one CSS pixel wide at every canvas zoom. */
const FRAME_WIDTH = 1;
const HANDLE_RING_WIDTH = 1;
/** The 1px selection stroke, centred on half pixels so every side is crisp. */
function strokeBox(x, y, width, height) {
  const left = Math.round(x) + FRAME_WIDTH / 2;
  const top = Math.round(y) + FRAME_WIDTH / 2;
  const right = Math.round(x + width) - FRAME_WIDTH / 2;
  const bottom = Math.round(y + height) - FRAME_WIDTH / 2;
  return {
    left,
    top,
    right,
    bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

function strokeCrispRect(ctx, x, y, width, height) {
  const box = strokeBox(x, y, width, height);
  ctx.strokeRect(box.left, box.top, box.width, box.height);
}

/** Put a handle on the same centreline as the stroked selection frame. */
function frameCentre(point, screen) {
  const box = strokeBox(screen.x, screen.y, screen.width, screen.height);
  const onLeft = point.x <= screen.x + 0.01;
  const onRight = point.x >= screen.x + screen.width - 0.01;
  const onTop = point.y <= screen.y + 0.01;
  const onBottom = point.y >= screen.y + screen.height - 0.01;
  return {
    x: onLeft ? box.left : onRight ? box.right : (box.left + box.right) / 2,
    y: onTop ? box.top : onBottom ? box.bottom : (box.top + box.bottom) / 2,
  };
}

/** One resize handle: a white square inside a selection-coloured ring. */
function paintHandle(ctx, point, color, size = HANDLE_SIZE) {
  const half = size / 2;
  const x = point.x - half;
  const y = point.y - half;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x, y, size, size);
  ctx.strokeStyle = color;
  ctx.lineWidth = HANDLE_RING_WIDTH;
  ctx.strokeRect(x, y, size, size);
}

/**
 * Draws the selection outline and resize handles for an object or a region.
 *
 * Screen space, not document space: the frame must stay 1px and the handles
 * 8x8 at any zoom, exactly like Figma and Photoshop. The transform is
 * carried in the viewport argument instead of ctx.setTransform so handles do
 * not blur or scale up.
 */
export function drawSelection(
  ctx,
  rect,
  viewport,
  withHandles,
  node = null,
  showCornerRadius = false,
  tool = null,
  gradientAdjusting = false,
  selectedPuppetPin = null,
  paintOutline = false,
) {
  // A boxless layer (audio) has nothing to outline and no handles to grab.
  const isRegion = node?.kind === NODE_KIND.REGION;
  const botAccent = node?.id ? getBotSelectionAccent(node.id) : null;
  const strokeColor = isRegion
    ? node.color || REGION_COLOR
    : botAccent?.color || SELECTION_COLOR;
  // A rotated or sheared node needs its true outline rather than the axis-
  // aligned box; the flag decides which path below draws.
  const rotated = Boolean(node && ((node.rotation ?? 0) || (node.shear ?? 0)));

  // Only while a gradient control is actually being dragged does the box
  // step aside — the gradient controls are the adjust surface, and the box
  // would sit on top of the handles the user is dragging. Any other time the
  // box stays, so the select tool reads exactly like it does on every other
  // node.
  if (node && nodeGradientFill(node) && gradientAdjusting) {
    drawGradientOverlay(ctx, node, viewport);
    return;
  }

  // An endpoint-editable stroke (a line or an arrow) shows its own path and
  // two endpoint handles instead of the 8-handle bbox — the box would promise
  // a resize the endpoint handles replace (Figma's line editing). A rotated
  // or sheared stroke fails isEndpointEditable and keeps the normal chrome.
  if (node && isEndpointEditable(node)) {
    const screenEndpoints = absolutePathEndpoints(node).map((endpoint) =>
      docToScreenPoint(endpoint, viewport),
    );
    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = FRAME_WIDTH;
    ctx.beginPath();
    screenEndpoints.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.stroke();
    // Stroked along the path, so its centreline is the path: the endpoint
    // handles centre on the raw point, with no frame inset to compensate for.
    if (withHandles) {
      screenEndpoints.forEach((point) => paintHandle(ctx, point, strokeColor));
    }
    ctx.restore();
    return;
  }

  ctx.save();
  // Paint tools keep only a faint outline of the image (no handles).
  if (paintOutline) ctx.globalAlpha = 0.2;
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = FRAME_WIDTH;

  let screenHandles;
  let screenCorners;
  if (rotated) {
    ctx.beginPath();
    screenCorners = nodeCorners(node).map(corner => docToScreenPoint(corner, viewport));
    screenCorners.forEach((screen, index) => {
      if (index === 0) ctx.moveTo(screen.x, screen.y);
      else ctx.lineTo(screen.x, screen.y);
    });
    ctx.closePath();
    ctx.stroke();
    // The rotated frame is stroked *along* the true outline, so its centreline
    // is the node's own edge — the handle centres on the raw corner.
    screenHandles = selectionHandlePoints(node).map((point) =>
      docToScreenPoint(point, viewport),
    );
  } else {
    const screen = docToScreenRect(rect, viewport);
    const sectionRadius =
      node && (node.isSection || node.containerType === "section")
        ? Math.max(0, Number(node.cornerRadius) || 0) * viewport.zoom
        : 0;
    if (sectionRadius > 0) {
      // Trace the Section's own rounded edge instead of adding a second,
      // square selection box on top of it.
      const box = strokeBox(screen.x, screen.y, screen.width, screen.height);
      ctx.beginPath();
      roundRectPath(ctx, box.left, box.top, box.width, box.height, sectionRadius);
      ctx.stroke();
    } else {
      strokeCrispRect(ctx, screen.x, screen.y, screen.width, screen.height);
    }
    // Same centreline the frame was stroked on, including the far edges.
    screenHandles = handlePoints(screen).map((point) => frameCentre(point, screen));
  }

  if (withHandles) {
    screenHandles.forEach((point) => paintHandle(ctx, point, strokeColor));

    // Render rotation handle stem and grip knob matching rotationHandleGeometry (never on a Frame)
    if (
      node &&
      !node.isFrame &&
      !node.frame &&
      node.kind !== "frame" &&
      !node.isSection &&
      node.containerType !== "section" &&
      node.kind !== "section"
    ) {
      const geom = rotationHandleGeometry(node, viewport.zoom);
      if (geom?.base && geom?.grip) {
        const baseScreen = docToScreenPoint(geom.base, viewport);
        const gripScreen = docToScreenPoint(geom.grip, viewport);
        ctx.beginPath();
        ctx.moveTo(baseScreen.x, baseScreen.y);
        ctx.lineTo(gripScreen.x, gripScreen.y);
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = FRAME_WIDTH;
        ctx.stroke();

        ctx.beginPath();
        if (typeof ctx.arc === "function") {
          ctx.arc(gripScreen.x, gripScreen.y, 4, 0, Math.PI * 2);
        }
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = FRAME_WIDTH;
        ctx.stroke();
      }
    }

    // Render Figma-style inner corner radius dot handles for RECT nodes when hovered
    if (node && node.kind === NODE_KIND.RECT && showCornerRadius) {
      const radiusHandles = rectCornerRadiusHandles(node).map((point) =>
        docToScreenPoint(point, viewport),
      );
      for (const pt of radiusHandles) {
        ctx.beginPath();
        if (typeof ctx.arc === "function") {
          ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
        }
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = FRAME_WIDTH;
        ctx.stroke();
      }
    }
  }

  const drawingShape = tool === TOOL.RECT || tool === TOOL.ELLIPSE || tool === TOOL.FRAME || tool === TOOL.SECTION;
  if (withHandles || (drawingShape && node && (node.width > 2 || node.height > 2))) {
    paintSizeLabel(
      ctx,
      docToScreenRect(rect, viewport),
      `${Math.round(node?.width ?? rect.width)} × ${Math.round(node?.height ?? rect.height)}`,
      strokeColor,
      isFrameSelectionBoundary(node) ? screenCorners : null,
      node,
    );
  }

  // Perspective corners render only while the perspective tool is armed:
  // a stored grid from an earlier session must not show as a second,
  // confusing transform overlay when another tool is active.
  if (node && tool === "perspective") {
    drawPerspectiveWarpChrome(ctx, node, viewport);
  }

  // The mesh grid renders only while mesh-warp or distort is armed, for the
  // same reason as the perspective corners: one transform overlay at a time.
  if (tool === "distort") {
    drawDistortMeshChrome(ctx, node, viewport);
  }

  if (node && tool === "puppet_warp") {
    drawPuppetWarpChrome(ctx, node, viewport, selectedPuppetPin);
  }

  // Draw gradient control vector line and stop points if node fill is a gradient
  // (reached via the early return above — this guard keeps the overlay off
  // nodes whose fill is not a gradient, e.g. when drawSelection is reused).
  if (node && nodeGradientFill(node)) {
    drawGradientOverlay(ctx, node, viewport);
  }
  ctx.restore();
}

/** Draws the gradient direction line and color stop control handles overlay on a node */
export function drawGradientOverlay(ctx, node, viewport) {
  const active = nodeGradientFill(node);
  if (!active) return;
  const parsed = parseGradient(active.fill);
  if (!parsed || parsed.type === "solid" || parsed.type === "mesh") return;

  const { line } = gradientLineGeometry(node, parsed);
  const center = { x: node.x + node.width / 2, y: node.y + node.height / 2 };
  const rotation = node.rotation ?? 0;
  const startDoc = rotatePointAround({ x: line.startX, y: line.startY }, center, rotation);
  const endDoc = rotatePointAround({ x: line.endX, y: line.endY }, center, rotation);

  const pStart = docToScreenPoint(startDoc, viewport);
  const pEnd = docToScreenPoint(endDoc, viewport);

  ctx.save();
  // Draw connecting gradient line
  ctx.beginPath();
  ctx.moveTo(pStart.x, pStart.y);
  ctx.lineTo(pEnd.x, pEnd.y);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
  ctx.shadowBlur = 4;
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Draw gradient stop handles along the vector line
  const stops = parsed.stops || [];
  for (const stop of stops) {
    const posRatio = (stop.position ?? 0) / 100;
    const sx = pStart.x + (pEnd.x - pStart.x) * posRatio;
    const sy = pStart.y + (pEnd.y - pStart.y) * posRatio;

    // Drop shadow circle
    ctx.beginPath();
    ctx.arc(sx, sy, 6, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
    ctx.fill();

    // Color fill circle
    ctx.beginPath();
    ctx.arc(sx, sy, 6, 0, Math.PI * 2);
    ctx.fillStyle = stop.color || "#ffffff";
    ctx.fill();

    // White outline
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
  }

  // The endpoints read differently from the stops: hollow rings, so the two
  // grab targets (drag the line end, drag a stop) are visually distinct.
  for (const point of [pStart, pEnd]) {
    ctx.beginPath();
    ctx.arc(point.x, point.y, 7, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(point.x, point.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.lineWidth = 2;
    // The design system's mint — the UI has no blue, and the ring matches the
    // selection chrome the gradient controls replace.
    ctx.strokeStyle = "#a7ffd4";
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * The set of picked nodes: a thin outline around each, and a dashed box with
 * corner resize handles around the combined bounds to scale the set as a whole.
 */
export function drawSelectionSet(ctx, nodes, viewport) {
  const boxed = nodes ?? [];
  if (boxed.length === 0) return;

  ctx.save();
  ctx.strokeStyle = SELECTION_COLOR;
  ctx.lineWidth = FRAME_WIDTH;

  for (const node of boxed) {
    const box = docToScreenRect(nodeAABB(node), viewport);
    strokeCrispRect(ctx, box.x, box.y, box.width, box.height);
  }

  const combined = combinedBounds(boxed.map((node) => nodeAABB(node)));
  if (combined) {
    const box = docToScreenRect(combined, viewport);
    ctx.setLineDash([5, 4]);
    strokeCrispRect(ctx, box.x, box.y, box.width, box.height);

    // Corner handles on the combined box, matching the single-node chrome —
    // and on the frame's centreline, same as the axis-aligned case.
    ctx.setLineDash([]);
    handlePoints(box).forEach((point) =>
      paintHandle(ctx, frameCentre(point, box), SELECTION_COLOR),
    );
  }

  ctx.restore();
}

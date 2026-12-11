/**
 * Pointer down tool routing and double-click handlers for the editor stage.
 */

import { NODE_KIND, canConvertToPath, isHiddenByGroup, isLockedByGroup } from "./scene_model.js";
import { TOOL, toolUsesColor } from "./editor_constants.js";
import { marqueeItemForMode } from "./tool_families.js";
import { canvasDrillTarget, isFrameSelectionBoundary } from "./frame-selection-unit.js";
import {
  handleFromPoints,
  nodesBounds,
  selectionHandlePoints,
} from "./scene_geometry.js";
import { HANDLE_GRAB_RADIUS } from "./scene_renderer.js";
import * as ops from "./doc_ops.js";

function getFrameHandleUnder(frame, point, api) {
  if (!frame) return null;
  const zoom = api.getViewport?.()?.zoom ?? 1;
  const tolerance = (HANDLE_GRAB_RADIUS || 8) / (zoom || 1);
  const targetNode = api.getEffectiveNode?.(frame) ?? frame;
  const points = selectionHandlePoints(targetNode);
  return handleFromPoints(points, point, tolerance);
}

/** Double-click selects the next ancestor only; editing waits until that layer is current. */
function drillOneLevel(api, hit) {
  const doc = api.getDocument?.();
  if (!doc?.nodes?.length || typeof api.select !== "function") return false;
  const selectedNodes = api.getSelectedNodes?.() ?? [];
  const selectedIds = api.getSelectedIds?.() ?? selectedNodes.map(node => node?.id).filter(Boolean);
  const selectedGroupId = api.getSelectedGroup?.()?.id ?? api.getSelectedGroupId?.() ?? null;
  const decision = canvasDrillTarget(doc, hit, { selectedIds, selectedGroupId });
  if (!decision || decision.action !== "select") return false;
  // `setIsolationGroupId` is engine-internal (it is stripped from the public
  // API); `enterGroup` is the public door and also selects the target child.
  if (!api.enterGroup?.(decision.node.id)) {
    api.setIsolationGroupId?.(decision.node.parentId ?? null);
  }
  api.select(decision.node.id);
  return true;
}

function findHitHandle(frame, point, event, api, nodeHandleUnder) {
  const doc = api.getDocument?.();
  if (frame.visible === false || frame.locked || frame.lockPosition ||
      (doc && (isHiddenByGroup(doc, frame) || isLockedByGroup(doc, frame)))) return null;
  if (typeof nodeHandleUnder === "function") {
    const handle = nodeHandleUnder(frame, event);
    if (handle) return handle;
  }
  return getFrameHandleUnder(frame, point, api);
}

export function createPointerDownDispatcher({
  api,
  shared,
  pan,
  drawing,
  shapes,
  marquee,
  selection,
  transform,
  setGesture,
}) {
  function dispatchDown(event, spaceDown) {
    if (spaceDown || event.button === 1 || api.getTool() === TOOL.HAND) {
      if (!shared) pan.startPan(event);
    } else if (event.altKey && toolUsesColor(api.getTool())) {
      drawing.pickColor(event);
    } else if (api.getTool() === TOOL.DROPPER) {
      if (drawing.pickColor(event)) api.setTool(api.getToolBeforeDropper());
    } else if (api.getTool() === TOOL.FILL) {
      const fillCol = event.altKey
        ? api.getToolBackgroundColor?.() ?? api.getBackgroundColor?.() ?? "#ffffff"
        : api.getColor();
      void api.fillSelection?.(fillCol, {
        opacity: api.getFillOpacity?.() ?? 1,
        point: api.toDocPoint(event.clientX, event.clientY),
        tolerance: api.getFillTolerance?.() ?? 32,
        contiguous: api.getFillContiguous?.() ?? true,
        sampleAll: api.getFillSampleAll?.() ?? false,
      });
    } else if (api.getTool() === TOOL.GRADIENT) {
      setGesture({
        kind: "gradient",
        start: api.toDocPoint(event.clientX, event.clientY),
      });
    } else if (api.getSelectionTransform?.()) {
      transform.startSelectionTransformDrag(event);
    } else if (
      api.getTool() === TOOL.BRUSH ||
      api.getTool() === TOOL.ERASER ||
      api.getTool() === TOOL.HEALING ||
      [
        TOOL.BLUR,
        TOOL.SHARPEN,
        TOOL.SMUDGE,
        TOOL.DODGE,
        TOOL.BURN,
        TOOL.SPONGE,
      ].includes(api.getTool())
    ) {
      if (api.getMaskEdit()) {
        setGesture({ kind: "maskPaint" });
        api.beginMaskStroke();
        api.paintMaskStroke(api.toDocPoint(event.clientX, event.clientY));
      } else if (api.getTool() === TOOL.BRUSH) {
        drawing.startBrush(event);
      } else if (
        [
          TOOL.BLUR,
          TOOL.SHARPEN,
          TOOL.SMUDGE,
          TOOL.DODGE,
          TOOL.BURN,
          TOOL.SPONGE,
        ].includes(api.getTool())
      ) {
        drawing.startRetouch(event);
      } else if (api.getTool() === TOOL.ERASER) {
        drawing.startEraser(event);
      } else {
        drawing.startHealing(event);
      }
    } else if (api.getTool() === TOOL.ARROW) {
      shapes.startArrow(event);
    } else if (api.getTool() === TOOL.LINE) {
      shapes.startArrow(event, { line: true });
    } else if (
      api.getTool() === TOOL.FRAME ||
      api.getTool() === TOOL.SECTION ||
      api.getTool() === TOOL.RECT ||
      api.getTool() === TOOL.ELLIPSE
    ) {
      shapes.startShape(event);
    } else if (api.getTool() === TOOL.POLYGON || api.getTool() === TOOL.STAR) {
      shapes.startPolyShape(event);
    } else if (api.getTool() === TOOL.TEXT) {
      shapes.startText(event);
    } else if (api.getTool() === TOOL.PEN) {
      drawing.startPen(event, "pen");
    } else if (api.getTool() === TOOL.CURVATURE_PEN) {
      drawing.startPen(event, "curvature_pen");
    } else if (api.getTool() === TOOL.FREE_PEN) {
      drawing.startPen(event, "free_pen");
    } else if (api.getTool() === TOOL.LASSO) {
      marquee.startLassoDrag(event);
    } else if (api.getTool() === TOOL.WAND) {
      marquee.startWandSelect(event);
    } else if (api.getTool() === TOOL.MARQUEE) {
      const interaction = marqueeItemForMode(
        api.getMarqueeMode?.(),
      )?.interaction;
      if (interaction === "magicWand") marquee.startWandSelect(event);
      else if (interaction === "polygonLasso") marquee.clickPolygonVertex(event);
      else if (interaction === "magneticLasso") marquee.clickMagneticAnchor(event);
      else marquee.startPixelMarquee(event);
    } else if (api.getTool() === TOOL.SELECT_REGION) {
      if (api.getSelectionTransform?.()) {
        transform.startSelectDrag(event);
      } else {
        marquee.startPixelMarquee(event);
      }
    } else if (api.getTool() === TOOL.REGION) {
      selection.startRegion(event);
    } else if (api.getTool() === TOOL.CROP) {
      transform.startCropDrag(event);
    } else {
      transform.startSelectDrag(event);
    }
  }

  return { dispatchDown };
}

export function handleEditorDoubleClick(event, { api, nodeHandleUnder, selectionBeforeSequence } = {}) {
  if (api.getTool() === TOOL.CROP && api.getCropRect?.()) {
    const point = api.toDocPoint(event.clientX, event.clientY);
    const rect = api.getCropRect();
    const inside =
      point.x >= rect.x &&
      point.x <= rect.x + rect.width &&
      point.y >= rect.y &&
      point.y <= rect.y + rect.height;
    if (inside) {
      api.applyCrop();
      api.setTool(TOOL.SELECT);
      return;
    }
    return;
  }
  if (
    api.getTool() === TOOL.MARQUEE &&
    api.getMarqueeMode?.() === "poly" &&
    api.getPolygonDraft?.()
  ) {
    api.closePolygonLasso();
    return;
  }
  if (
    api.getTool() === TOOL.MARQUEE &&
    api.getMarqueeMode?.() === "magnetic" &&
    api.getMagneticLassoDraft?.()
  ) {
    api.finishMagneticLasso?.();
    return;
  }
  const currentTool = api.getTool();
  if (
    (currentTool === TOOL.PEN ||
      currentTool === TOOL.CURVATURE_PEN ||
      currentTool === TOOL.FREE_PEN) &&
    api.getPenDraft?.()
  ) {
    api.finishPen();
    return;
  }
  const point = api.toDocPoint(event.clientX, event.clientY);
  const hit = api.nodeAtPoint(point);
  // With a Frame/Group already selected, double-click first drills into it;
  // the leaf editor owns the next double-click.
  const selected = api.getSelected?.() ?? api.getSelectedNodes?.()?.[0] ?? null;
  // A group selection lists every member, so the primary selected node can be
  // the leaf while the group is still the unit that owns the selection.
  const selectedGroup = api.getSelectedGroup?.() ?? null;
  // A text layer or an open path is edited in place even when its group owns
  // the selection: drilling out to the parent would hide the very leaf the
  // pointer is on. Shapes still drill into their group first.
  const directEditHit = Boolean(
    hit &&
      (hit.kind === NODE_KIND.TEXT ||
        (hit.kind === NODE_KIND.PATH && hit.pen === true)),
  );
  // The first click of a double-click promotes a leaf to its group unit, so a
  // container can own the selection without the user having chosen it. Only
  // drill when something was already selected before this click sequence;
  // otherwise the leaf under the pointer is what was aimed at.
  const selectionPreexisted =
    selectionBeforeSequence == null || selectionBeforeSequence.length > 0;
  const selectedIsContainer = Boolean(
    selectionPreexisted &&
      (selectedGroup ||
        (selected && (isFrameSelectionBoundary(selected) || selected.kind === NODE_KIND.GROUP))),
  );
  if (hit && selectedIsContainer && !directEditHit && currentTool === TOOL.SELECT && drillOneLevel(api, hit)) return;
  // With nothing selected, a directly editable leaf wins: text edits in place
  // and shapes enter anchor editing even when nested.
  const editableHit = Boolean(
    hit &&
      (hit.kind === NODE_KIND.TEXT ||
        (hit.kind === NODE_KIND.PATH && hit.pen === true) ||
        (currentTool === TOOL.SELECT && canConvertToPath(hit))),
  );
  if (hit && !editableHit && currentTool === TOOL.SELECT && drillOneLevel(api, hit)) return;
  if (hit) {
    if (hit.kind === NODE_KIND.TEXT) {
      api.endMaskEdit?.();
      api.selectExactly([hit.id]);
      api.beginTextEdit(hit.id);
      return;
    }
    if (hit.kind === NODE_KIND.PATH && hit.pen === true) {
      api.endMaskEdit?.();
      api.selectExactly([hit.id]);
      api.beginEdit(hit.id);
      return;
    }
    if (currentTool === TOOL.SELECT && canConvertToPath(hit)) {
      // A double-click on a resize/rotate handle is a transform affordance,
      // not a request to rewrite the shape as a path. Without this, adjusting
      // a rotated rectangle and then double-clicking near its handle silently
      // turned it into a Vector and dropped its rectangle properties.
      if (api.hasHandleUnder?.(event)) return;
      // Basic vector shapes become editable anchors through the same undoable
      // conversion as the inspector. Target the leaf, not its selected group.
      api.endMaskEdit?.();
      if (api.convertSelectedToPath(hit.id)) {
        api.selectExactly([hit.id]);
        api.beginEdit(hit.id);
      }
      return;
    }
  }

  if (currentTool === TOOL.SELECT) {
    const doc = api.getDocument?.();
    const selected = api.getSelected?.() ?? api.getSelectedNodes?.()?.[0] ?? null;
    const selectedNode = typeof selected === "string" ? api.getNode?.(selected) : selected;
    let targetFrame = null;
    let hitHandle = null;

    if (selectedNode && isFrameSelectionBoundary(selectedNode)) {
      hitHandle = findHitHandle(selectedNode, point, event, api, nodeHandleUnder);
      if (hitHandle) targetFrame = selectedNode;
    }
    if (!targetFrame && hit && isFrameSelectionBoundary(hit)) {
      hitHandle = findHitHandle(hit, point, event, api, nodeHandleUnder);
      if (hitHandle) targetFrame = hit;
    }
    if (!targetFrame && doc?.nodes) {
      for (let i = doc.nodes.length - 1; i >= 0; i--) {
        const candidate = doc.nodes[i];
        if (isFrameSelectionBoundary(candidate)) {
          hitHandle = findHitHandle(candidate, point, event, api, nodeHandleUnder);
          if (hitHandle) {
            targetFrame = candidate;
            break;
          }
        }
      }
    }

    if (targetFrame && hitHandle) {
      const directChildren = (doc?.nodes ?? []).filter(
        (node) => node.parentId === targetFrame.id && node.kind !== NODE_KIND.REGION,
      );
      if (directChildren.length === 0) return;

      const aabb = nodesBounds(directChildren);
      if (!aabb) return;

      // Snap the enclosing edges outward so clipped Frames retain all child pixels.
      const newX = Math.floor(aabb.x / 4) * 4;
      const newY = Math.floor(aabb.y / 4) * 4;
      const right = Math.ceil((aabb.x + aabb.width) / 4) * 4;
      const bottom = Math.ceil((aabb.y + aabb.height) / 4) * 4;
      const newWidth = Math.max(4, right - newX);
      const newHeight = Math.max(4, bottom - newY);

      const changed =
        targetFrame.x !== newX ||
        targetFrame.y !== newY ||
        targetFrame.width !== newWidth ||
        targetFrame.height !== newHeight;

      if (changed) {
        if (typeof api.updateNode === "function") {
          api.updateNode(targetFrame.id, {
            x: newX,
            y: newY,
            width: newWidth,
            height: newHeight,
          });
        } else if (typeof api.setDoc === "function") {
          api.setDoc(
            ops.updateNode(doc, targetFrame.id, {
              x: newX,
              y: newY,
              width: newWidth,
              height: newHeight,
            }),
          );
        }
      }
      if (api.selectExactly) api.selectExactly([targetFrame.id]);
      else api.select?.(targetFrame.id);
      return;
    }
  }

  if (!hit) return;
  if (currentTool === TOOL.SELECT && api.enterGroup(hit.id)) return;
  if (hit.kind === NODE_KIND.IMAGE) {
    if (hit.locked) return;
    api.select(hit.id);
    api.setTool(TOOL.CROP);
    return;
  }
  if (hit.kind === NODE_KIND.REGION) {
    api.select(hit.id);
    api.beginRegionLabelEdit(hit.id);
  }
}

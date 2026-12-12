import { getCanvasType } from "../editor/canvas-composition-model.js";
import { nodeAtPoint } from "../editor/doc_ops_nodes.js";
import { toNodeLocal } from "../editor/scene_geometry.js";
import { applyComponentProperties } from "../editor/component_properties.js";
import { applyInstanceOverrides } from "../editor/instance-overrides.js";
import { fitTransform } from "./instance-fit.js";

/** Handlers read this render's current engine and instance selection. */
export function editorPageInteractions({ mixedLayers, engine, resolveCanvas,
  onAdjustView, onOpenCanvasSource, adjustingInstanceId, onCancelAdjustView,
  onFinishAdjustView, selectedInstanceChild, onSelectInstanceChild }) {
  const openInstanceAtPoint = (event) => {
    if (!mixedLayers || !engine) return;
    const point = engine.toDocPoint(event.clientX, event.clientY);
    const hit = engine.nodeAtPoint(point);
    if (hit?.kind !== "canvasInstance") return;
    event.preventDefault();
    event.stopPropagation();
    const source = resolveCanvas?.(hit.sourceCanvasId);
    if (getCanvasType(source) === "3d") {
      engine.selectExactly([hit.id]);
      if (hit.instance?.overrides?.viewLocked !== true) onAdjustView?.(hit.id);
      return;
    }
    if (source && onSelectInstanceChild) {
      const mode = hit.instance?.layoutMode;
      const host = mode === "fill" ? engine.getDocument() : null;
      const box = host ? { ...hit, x: 0, y: 0, width: host.width, height: host.height } : hit;
      const local = toNodeLocal(box, point);
      const fit = fitTransform(source, box.width, box.height, mode);
      const evaluated = applyInstanceOverrides(applyComponentProperties(source, hit.componentProperties), hit.instance);
      const child = nodeAtPoint(evaluated, {
        x: (local.x - fit.left) / fit.scaleX,
        y: (local.y - fit.top) / fit.scaleY,
      });
      if (child) onSelectInstanceChild({
        instanceId: hit.id, sourceCanvasId: hit.sourceCanvasId, nodeId: child.id, nodeIds: [child.id],
      });
      return;
    }
    onOpenCanvasSource?.(hit.sourceCanvasId, hit.id);
  };
  const handleAdjustmentKey = (event) => {
    if (!adjustingInstanceId) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancelAdjustView?.();
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      onFinishAdjustView?.();
    }
  };
  const finishAdjustmentOutside = (event) => {
    if (
      adjustingInstanceId &&
      !event.target.closest?.(`[data-instance-id="${adjustingInstanceId}"]`)
    )
      onFinishAdjustView?.();
    releaseNestedPointerFocus(event);
  };
  const releaseNestedPointerFocus = (event) => {
    if (
      selectedInstanceChild &&
      !event.target.closest?.('[data-testid="editor-three-instance-input"]')
    ) {
      onSelectInstanceChild?.(null);
    }
  };

  return { openInstanceAtPoint, handleAdjustmentKey, finishAdjustmentOutside,
    releaseNestedPointerFocus };
}

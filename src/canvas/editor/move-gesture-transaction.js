import * as ops from "./doc_ops.js";
import { captureMoveGestureFrame, moveGestureIds } from "./move_gesture.js";

/** Capture once before the first preview, including the untouched redo branch. */
export function captureMoveRollback(api, gesture) {
  if (gesture.rollbackState) return;
  gesture.rollbackState = {
    session: api.captureDocumentSession?.() ?? null,
    doc: api.getDocument(),
    selectedIds: api.getSelectedIds?.() ?? [gesture.id],
    groupId: api.getSelectedGroup?.()?.id ?? null,
    isolationId: api.getIsolationGroupId?.() ?? null,
  };
}

/** Defer cloning until a real drag, then let its release own the history entry. */
export function beginAltDuplicate(api, gesture) {
  const doc = api.getDocument();
  const groupId = api.getSelectedGroup?.()?.id ?? null;
  captureMoveRollback(api, gesture);
  const duplicate = () => {
    if (groupId) api.selectExactly?.([groupId]);
    if (typeof api.duplicateSelected === "function") {
      api.duplicateSelected({ commit: false, repeatTransform: false });
    } else {
      const result = ops.duplicateNode(doc, gesture.id, 0);
      if (!result.id) return;
      api.setDoc(result.doc, { commit: false });
      api.select?.(result.id);
    }
  };
  // Preview selection belongs to the pending snapshot, not the original
  // history entry: one undo must reselect the original selection units.
  if (api.mute) api.mute(duplicate); else duplicate();
  const target = api.getSelected?.();
  if (!target || doc.nodes.some(node => node.id === target.id)) return false;
  const next = api.getDocument();
  const base = api.getSelectedNodes?.() ?? [target];
  const ids = moveGestureIds(api, next, base);
  if (!ids.length) return false;
  gesture.id = target.id;
  gesture.origins = captureMoveGestureFrame(next, ids).origins;
  gesture.duplicated = true;
  return true;
}

/** Switch previews at the same pointer delta, always from the press geometry. */
export function syncMoveDuplicate(api, gesture, altKey) {
  if (!gesture.beginDuplicate) return true;
  if (Boolean(altKey) === gesture.duplicated) return !gesture.duplicateOnly || altKey;
  if (gesture.moved) {
    rollbackMoveGesture(api, gesture);
    gesture.activeSnap = false;
  }
  if (altKey) {
    gesture.source = { id: gesture.id, origins: gesture.origins };
    if (gesture.beginDuplicate(gesture)) return true;
    // A refused copy must not leave an unselected draft or an empty undo step.
    rollbackMoveGesture(api, gesture);
    gesture.moved = false;
    api.setGuides?.([]);
    return false;
  }
  Object.assign(gesture, gesture.source, { duplicated: false });
  // A group containing locked artwork can be copied but cannot be moved.
  if (gesture.duplicateOnly) {
    gesture.moved = false;
    api.setGuides?.([]);
    return false;
  }
  return true;
}

const TRANSFORM_ROLLBACK_KINDS = new Set([
  "move",
  "resize",
  "rotate",
  "cornerRadius",
  "endpoint",
  "gradientStop",
  "gradientEndpoint",
  "gradientLine",
  "perspectiveCorner",
  "meshPoint",
  "puppetPin",
]);

export function rollbackMoveGesture(api, gesture) {
  if (!TRANSFORM_ROLLBACK_KINDS.has(gesture?.kind) || !gesture.rollbackState) return false;
  const { doc, selectedIds, groupId, session } = gesture.rollbackState;
  if (session && api.restoreDocumentSession) {
    api.restoreDocumentSession(session);
  } else {
    api.setDoc(doc, { commit: false });
    api.selectExactly?.(selectedIds);
  }
  if (groupId) api.selectGroup?.(groupId);
  if (gesture.rollbackState.isolationId) api.setIsolationGroupId?.(gesture.rollbackState.isolationId);
  return true;
}

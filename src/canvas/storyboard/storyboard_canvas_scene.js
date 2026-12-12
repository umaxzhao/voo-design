/**
 * Frame content is exactly the 16:9 output: one image/video layer and nothing
 * else. Shot number and duration live in the Frame name, outside the output
 * rect, so labels are never part of the exported picture.
 */
import {
  createGroupNode,
  createImageNode,
  createRectNode,
  NODE_KIND,
} from "../editor/scene_model.js";
import { createVideoNode } from "../editor/scene-video.js";
import {
  STORYBOARD_FRAME_FIELD,
  STORYBOARD_FRAME_ROLE,
  formatTimecode,
  frameNameForShot,
  shotTimeline,
} from "./storyboard_canvas_link.js";

const F = STORYBOARD_FRAME_FIELD;
const R = STORYBOARD_FRAME_ROLE;

export const STORYBOARD_CHILD_ROLE = Object.freeze({
  PREVIEW: "preview",
  RESULT: "result",
});

export const STORYBOARD_CONTENT_HISTORY_LIMIT = 24;
export const STORYBOARD_FRAME_BACKGROUND = "#0b0b0f";

const isObject = (value) => Boolean(value) && typeof value === "object";

export function shotChildNodeId(frameId, role) {
  return `${frameId}-${role}`;
}

/** Direct and nested children of a Frame, in document order. */
export function frameDescendants(nodes = [], frameId) {
  const ids = new Set([frameId]);
  const out = [];
  let grew = true;
  while (grew) {
    grew = false;
    for (const node of nodes ?? []) {
      if (!node?.id || ids.has(node.id)) continue;
      if (node.parentId && ids.has(node.parentId)) {
        ids.add(node.id);
        out.push(node);
        grew = true;
      }
    }
  }
  return out;
}

/** Move a Frame and everything inside it by the same delta. */
export function moveFrameSubtree(nodes = [], frameId, { x, y } = {}) {
  const frame = (nodes ?? []).find((node) => node?.id === frameId);
  if (!frame) return nodes;
  const nextX = Number(x);
  const nextY = Number(y);
  if (!Number.isFinite(nextX) || !Number.isFinite(nextY)) return nodes;
  const dx = nextX - (Number(frame.x) || 0);
  const dy = nextY - (Number(frame.y) || 0);
  if (dx === 0 && dy === 0) return nodes;
  const ids = new Set([frameId, ...frameDescendants(nodes, frameId).map((node) => node.id)]);
  return (nodes ?? []).map((node) =>
    ids.has(node?.id)
      ? { ...node, x: (Number(node.x) || 0) + dx, y: (Number(node.y) || 0) + dy }
      : node,
  );
}

function child(base, { id, frame, role, name }) {
  return {
    ...base,
    id,
    parentId: frame.id,
    name,
    storyboardChildRole: role,
    storyboardBoardId: frame[F.BOARD] ?? null,
    storyboardShotId: frame[F.SHOT] ?? null,
  };
}

function previewSource(shot) {
  return (
    shot?.thumbnail ??
    shot?.videoAsset?.url ??
    shot?.videoAsset?.poster ??
    null
  );
}

function innerRect(frame) {
  return {
    x: Number(frame.x) || 0,
    y: Number(frame.y) || 0,
    width: Math.max(1, Number(frame.width) || 1),
    height: Math.max(1, Number(frame.height) || 1),
  };
}

/**
 * The output layers of one shot Frame: the 16:9 still, or a placeholder. No
 * logo, caption or prompt text is drawn over the picture; those belong to the
 * Frame name and the storyboard UI outside the Frame.
 */
export function shotFrameChildren({ frame, shot, nodes = [] } = {}) {
  const rect = innerRect(frame);
  const existing = new Set((nodes ?? []).filter((node) => node.parentId === frame.id).map((node) => node.id));
  const children = [];
  const source = previewSource(shot);
  if (source) {
    children.push(
      child(
        createImageNode({
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          src: source,
          name: "Shot image",
        }),
        { id: shotChildNodeId(frame.id, STORYBOARD_CHILD_ROLE.PREVIEW), frame, role: STORYBOARD_CHILD_ROLE.PREVIEW, name: "Shot image" },
      ),
    );
  } else if (!existing.has(shotChildNodeId(frame.id, STORYBOARD_CHILD_ROLE.PREVIEW))) {
    children.push(
      child(
        createRectNode({
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          fill: "#16161c",
          stroke: "#2a2a33",
          strokeWidth: 1,
        }),
        { id: shotChildNodeId(frame.id, STORYBOARD_CHILD_ROLE.PREVIEW), frame, role: STORYBOARD_CHILD_ROLE.PREVIEW, name: "Shot image" },
      ),
    );
  }
  return children;
}

/** The separate result Frame: playable video when a movie exists, else poster. */
export function outputFrameChildren({ frame, board = {}, movie = null } = {}) {
  const rect = innerRect(frame);
  const children = [];
  if (movie?.url) {
    children.push(
      child(
        createVideoNode({
          box: rect,
          assetId: movie.assetId ?? null,
          src: movie.url,
          name: "Result video",
          media: { muted: false },
        }),
        { id: shotChildNodeId(frame.id, STORYBOARD_CHILD_ROLE.RESULT), frame, role: STORYBOARD_CHILD_ROLE.RESULT, name: "Result video" },
      ),
    );
  } else {
    const poster =
      (board?.shots ?? []).map(previewSource).filter(Boolean).at(-1) ?? null;
    if (poster) {
      children.push(
        child(
          createImageNode({
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            src: poster,
            name: "Result poster",
          }),
          { id: shotChildNodeId(frame.id, STORYBOARD_CHILD_ROLE.RESULT), frame, role: STORYBOARD_CHILD_ROLE.RESULT, name: "Result poster" },
        ),
      );
    } else {
      children.push(
        child(
          createRectNode({
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            fill: "#16161c",
            stroke: "#2a2a33",
            strokeWidth: 1,
          }),
          { id: shotChildNodeId(frame.id, STORYBOARD_CHILD_ROLE.RESULT), frame, role: STORYBOARD_CHILD_ROLE.RESULT, name: "Result poster" },
        ),
      );
    }
  }
  return children;
}

/** Deterministic descriptor for a shot Frame created by the link. */
export function shotFrameNode({ id, shot, index, board, rect }) {
  const timeline = shotTimeline(board?.shots);
  return {
    ...createGroupNode({
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      name: frameNameForShot(shot, index, timeline),
    }),
    id,
    frame: true,
    isFrame: true,
    containerType: "frame",
    clipContent: true,
    fill: STORYBOARD_FRAME_BACKGROUND,
    fillOpacity: 1,
    [F.BOARD]: board?.id ?? null,
    [F.SHOT]: shot?.id ?? null,
    [F.ROLE]: R.SHOT,
  };
}

export function outputFrameNode({ id, board, rect }) {
  const total = shotTimeline(board?.shots).at(-1)?.end ?? 0;
  return {
    ...createGroupNode({
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      name: `Film · ${formatTimecode(total).slice(0, 5)}`,
    }),
    id,
    frame: true,
    isFrame: true,
    containerType: "frame",
    clipContent: true,
    fill: STORYBOARD_FRAME_BACKGROUND,
    fillOpacity: 1,
    [F.BOARD]: board?.id ?? null,
    [F.ROLE]: R.OUTPUT,
  };
}

/** Children of a Frame as a stable fingerprint; geometry of the Frame excluded. */
export function frameContentFingerprint(nodes = [], frameId) {
  const children = frameDescendants(nodes, frameId)
    .map((node) => ({
      id: node.id,
      kind: node.kind,
      parentId: node.parentId ?? null,
      x: Math.round(Number(node.x) || 0),
      y: Math.round(Number(node.y) || 0),
      width: Math.round(Number(node.width) || 0),
      height: Math.round(Number(node.height) || 0),
      src: node.src ?? null,
      imageId: node.imageId ?? null,
      assetId: node.assetId ?? null,
      text: node.text ?? null,
      fill: typeof node.fill === "string" ? node.fill : null,
      fontSize: node.fontSize ?? null,
      opacity: node.opacity ?? 1,
    }))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const text = JSON.stringify(children);
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a-${(hash >>> 0).toString(16)}`;
}

/**
 * Replace a Frame's Storyboard children with `children`, keeping any other
 * user layer the Frame holds. Storyboard-owned children that are no longer
 * wanted are removed. Returns the same array reference when nothing changed.
 */
export function upsertFrameChildren(nodes = [], frameId, children = []) {
  const wanted = new Map(children.filter((node) => node?.id).map((node) => [node.id, node]));
  const result = [];
  let changed = false;
  for (const node of nodes ?? []) {
    if (node?.parentId !== frameId) {
      result.push(node);
      continue;
    }
    if (wanted.has(node.id)) {
      const next = wanted.get(node.id);
      wanted.delete(node.id);
      if (JSON.stringify(node) === JSON.stringify(next)) result.push(node);
      else {
        result.push(next);
        changed = true;
      }
      continue;
    }
    if (node.storyboardChildRole) {
      changed = true;
      continue;
    }
    result.push(node);
  }
  if (wanted.size === 0 && !changed) return nodes;
  return [...result, ...wanted.values()];
}

/** Append `hash` to a Frame's known-content history (bounded). */
export function rememberContentHash(history = [], hash) {
  const list = Array.isArray(history) ? history : [];
  if (list.at(-1) === hash) return list;
  return [...list, hash].slice(-STORYBOARD_CONTENT_HISTORY_LIMIT);
}

/** True when a Frame's content is a genuinely new user edit, not undo/redo. */
export function isNewContentEdit(frame, fingerprint) {
  if (!frame || !fingerprint || !frame[F.CONTENT]) return false;
  const history = Array.isArray(frame[F.CONTENT_HISTORY]) ? frame[F.CONTENT_HISTORY] : [];
  const known = [frame[F.CONTENT], ...history];
  return !known.includes(fingerprint);
}

export function isVideoChild(node) {
  return node?.kind === NODE_KIND.VIDEO;
}

export function movieFromFrame(nodes = [], frameId) {
  const video = frameDescendants(nodes, frameId).find(isVideoChild);
  return isObject(video) ? { assetId: video.assetId ?? null, src: video.src ?? null } : null;
}

/**
 * Canvas <-> Storyboard v2 link.
 *
 * The Storyboard board (storyboard_state.js) owns shot timing, generation and
 * approvals. The canvas owns where a shot lives and what the user drew inside
 * it. This module is the pure bridge between them:
 *
 * - A shot is one ordinary canvas Frame carrying stable metadata fields
 *   (storyboardShotId / storyboardBoardId / storyboardRole). Nothing here
 *   changes ordinary Frames: every helper requires the metadata.
 * - Identity is the shot id, never the array index. Frame ids are derived
 *   deterministically from board + shot so planning twice cannot insert a
 *   second Frame for the same shot.
 * - Syncing is one-way per field group and idempotent: board edits patch frame
 *   metadata, canvas edits raise a one-shot signal that the board consumes.
 *   That is what prevents update loops.
 * - Nothing is placed automatically on open: missing shots are only reported
 *   until the caller explicitly asks to place the board on the canvas.
 * - Deleting a shot never deletes its Frame. The old footage stays on the
 *   canvas as an orphan so a paid result is never destroyed by an edit.
 *
 * No React, no store, no host calls: the whole contract is unit-testable.
 */
import { CAMERA_MOVES, MOVE_SPEEDS } from "./storyboard_model.js";
import { boardReducer } from "./storyboard_state.js";

export const STORYBOARD_CANVAS_SCHEMA = "voo.storyboard.canvas-link";
export const STORYBOARD_CANVAS_VERSION = 1;

/** Frame metadata fields. Persisted with the node, so .voo keeps the link. */
export const STORYBOARD_FRAME_FIELD = Object.freeze({
  BOARD: "storyboardBoardId",
  SHOT: "storyboardShotId",
  ROLE: "storyboardRole",
  INDEX: "storyboardIndex",
  STATE: "storyboardState",
  VERSION: "storyboardVersionHash",
  START: "storyboardStart",
  END: "storyboardEnd",
  PREVIEW: "storyboardPreview",
  EDIT: "storyboardEdit",
  SYNCED_EDIT: "storyboardSyncedEdit",
  CONTENT: "storyboardContentHash",
  CONTENT_HISTORY: "storyboardContentHistory",
  ORPHAN: "storyboardOrphan",
  MOVIE: "storyboardMovieAssetId",
});

export const STORYBOARD_FRAME_ROLE = Object.freeze({
  SHOT: "shot",
  OUTPUT: "output",
  SOURCE: "source",
});

export const STORYBOARD_CANVAS_LAYOUT = Object.freeze({
  frameWidth: 480,
  frameHeight: 270,
  headerHeight: 44,
  gap: 40,
  margin: 80,
  columns: 3,
});

const F = STORYBOARD_FRAME_FIELD;
const R = STORYBOARD_FRAME_ROLE;
const SPEEDLESS = new Set(["static", "handheld"]);

const isObject = (value) => Boolean(value) && typeof value === "object";
const finite = (value) => Number.isFinite(Number(value)) ? Number(value) : null;

function slug(value) {
  const text = String(value ?? "").trim().replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return text || "board";
}

/** Deterministic frame id: the same board + shot always resolves to one id. */
export function shotFrameNodeId(boardId, shotId) {
  return `sb-${slug(boardId)}-${slug(shotId)}`;
}

export function outputFrameNodeId(boardId) {
  return `sb-${slug(boardId)}-output`;
}

/** A Frame that belongs to a Storyboard, or null. Ordinary Frames return null. */
export function storyboardFrameRole(node) {
  if (!isObject(node)) return null;
  // Child layers inherit the shot id for selection resolution, but only a real
  // Frame container is a Frame: never index a preview/logo/caption as one.
  if (node.isFrame !== true && node.frame !== true) return null;
  const role = node[F.ROLE];
  if (role === R.OUTPUT || role === R.SOURCE || role === R.SHOT) return role;
  return typeof node[F.SHOT] === "string" && node[F.SHOT] ? R.SHOT : null;
}

export function isStoryboardFrame(node, { boardId = null, role = null } = {}) {
  const nodeRole = storyboardFrameRole(node);
  if (!nodeRole) return false;
  if (role && nodeRole !== role) return false;
  if (boardId && node[F.BOARD] && node[F.BOARD] !== boardId) return false;
  return true;
}

export function isShotFrame(node) {
  return isStoryboardFrame(node, { role: R.SHOT });
}

function nodeIndex(nodes) {
  const byId = new Map();
  for (const node of nodes ?? []) {
    if (node?.id && !byId.has(node.id)) byId.set(node.id, node);
  }
  return byId;
}

/**
 * Index every Storyboard Frame in a document. Duplicate frames for one shot
 * are reported, never silently merged or deleted: the first in document order
 * stays the canonical one.
 */
export function indexStoryboardFrames(nodes = [], { boardId = null } = {}) {
  const byShot = new Map();
  const byFrame = new Map();
  const duplicates = [];
  const outputs = [];
  const sources = [];
  const seen = new Set();
  for (const node of nodes ?? []) {
    if (!node?.id || seen.has(node.id)) continue;
    seen.add(node.id);
    if (boardId && node[F.BOARD] && node[F.BOARD] !== boardId) continue;
    const role = storyboardFrameRole(node);
    if (!role) continue;
    if (role === R.OUTPUT) {
      outputs.push(node.id);
      continue;
    }
    if (role === R.SOURCE) {
      sources.push(node.id);
      continue;
    }
    byFrame.set(node.id, node);
    const existing = byShot.get(node[F.SHOT]);
    if (existing) {
      duplicates.push({ shotId: node[F.SHOT], frameIds: [existing.id, node.id] });
    } else {
      byShot.set(node[F.SHOT], node);
    }
  }
  return { byShot, byFrame, duplicates, outputs, sources };
}

function ancestorChain(byId, nodeId) {
  const chain = [];
  const seen = new Set();
  let current = byId.get(nodeId) ?? null;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.push(current);
    current = current.parentId ? byId.get(current.parentId) ?? null : null;
  }
  return chain;
}

/** Nearest shot Frame above (or equal to) a node, so child layers inherit it. */
export function nearestShotFrame(nodes, nodeId) {
  const byId = nodeIndex(nodes);
  return ancestorChain(byId, nodeId).find(isShotFrame) ?? null;
}

/** Stable shot ids for a selection; duplicates and child layers collapse. */
export function shotIdsForSelection(nodes, selectedIds = []) {
  const shotIds = [];
  for (const id of selectedIds ?? []) {
    const frame = nearestShotFrame(nodes, id);
    const shotId = frame?.[F.SHOT];
    if (shotId && !shotIds.includes(shotId)) shotIds.push(shotId);
  }
  return shotIds;
}

/** Film timecode. Defaults to 30 fps; hours only appear when needed. */
export function formatTimecode(seconds, fps = 30) {
  const rate = Number.isFinite(Number(fps)) && Number(fps) > 0 ? Math.round(Number(fps)) : 30;
  const total = Math.max(0, Number(seconds) || 0);
  const whole = Math.floor(total);
  const frames = Math.min(rate - 1, Math.floor((total - whole) * rate + 1e-6));
  const hh = Math.floor(whole / 3600);
  const mm = Math.floor((whole % 3600) / 60);
  const ss = whole % 60;
  const pad = (value) => String(value).padStart(2, "0");
  return `${hh > 0 ? `${pad(hh)}:` : ""}${pad(mm)}:${pad(ss)}:${pad(frames)}`;
}

/** Consecutive shot windows. Order is the board's order, not a frame's x/y. */
export function shotTimeline(shots = []) {
  let cursor = 0;
  return (shots ?? []).map((shot, index) => {
    const duration = Math.max(0, Number(shot?.duration) || 0);
    const start = cursor;
    cursor += duration;
    return {
      index,
      shotId: shot?.id ?? null,
      start,
      end: cursor,
      duration,
      startTimecode: formatTimecode(start),
      endTimecode: formatTimecode(cursor),
      durationTimecode: formatTimecode(duration),
    };
  });
}

function cameraLabel(shot) {
  const move = CAMERA_MOVES[shot?.cameraMove] ?? CAMERA_MOVES.static;
  const speed = SPEEDLESS.has(shot?.cameraMove) ? "" : MOVE_SPEEDS[shot?.moveSpeed] ?? "";
  const short = move.replace(/^camera /, "");
  return speed ? `${short} ${speed}` : short;
}

/** Default Frame label: shot number and duration only, outside the 16:9 output. */
export function frameNameForShot(shot, index, timeline = null) {
  const window = timeline?.[index] ?? null;
  const number = String(index + 1).padStart(2, "0");
  const duration = window ? window.durationTimecode.slice(0, 5) : "";
  return [number, duration].filter(Boolean).join(" · ");
}

/** Everything shown outside the output rect: number, timecode, move, state. */
export function frameMetadataForShot(shot, index, board = {}) {
  const shots = board?.shots ?? [];
  const timeline = shotTimeline(shots);
  const window = timeline[index] ?? { start: 0, end: 0, duration: 0 };
  return {
    shotId: shot?.id ?? null,
    index,
    number: String(index + 1).padStart(2, "0"),
    label: frameNameForShot(shot, index, timeline),
    start: window.start,
    end: window.end,
    duration: window.duration,
    startTimecode: formatTimecode(window.start),
    endTimecode: formatTimecode(window.end),
    durationTimecode: formatTimecode(window.duration),
    cameraMove: shot?.cameraMove ?? "static",
    camera: cameraLabel(shot),
    moveSpeed: shot?.moveSpeed ?? "normal",
    state: shot?.state ?? "draft",
    versionHash: shot?.versionHash ?? null,
    preview: shot?.thumbnail ?? shot?.videoAsset?.assetHash ?? shot?.assetHash ?? null,
  };
}

/** Bounding box of ordinary canvas content, ignoring Storyboard Frames. */
export function contentBounds(nodes = [], { boardId = null } = {}) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes ?? []) {
    if (isStoryboardFrame(node, { boardId })) continue;
    const x = finite(node?.x);
    const y = finite(node?.y);
    const width = finite(node?.width);
    const height = finite(node?.height);
    if (x === null || y === null || width === null || height === null || width <= 0 || height <= 0) continue;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + width);
    maxY = Math.max(maxY, y + height);
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY, right: maxX, bottom: maxY };
}

function intersects(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Place the board to the right of existing content. Existing Storyboard
 * Frames keep their dragged position and are treated as occupied cells, so a
 * new shot never lands on top of one.
 */
export function planStoryboardLayout({
  board = {},
  nodes = [],
  boardId = board?.id ?? null,
  layout = STORYBOARD_CANVAS_LAYOUT,
  origin = null,
} = {}) {
  const cell = { ...STORYBOARD_CANVAS_LAYOUT, ...(isObject(layout) ? layout : {}) };
  const bounds = contentBounds(nodes, { boardId });
  const baseX = origin?.x ?? (bounds ? bounds.right + cell.margin : 0);
  const baseY = origin?.y ?? (bounds ? bounds.y : 0);
  const stepX = cell.frameWidth + cell.gap;
  const stepY = cell.frameHeight + cell.headerHeight + cell.gap;
  const index = indexStoryboardFrames(nodes, { boardId });
  const occupied = [];
  for (const frame of [...index.byFrame.values(), ...index.outputs.map((id) => (nodes ?? []).find((node) => node?.id === id))]) {
    if (!frame) continue;
    occupied.push({
      x: Number(frame.x) || 0,
      y: Number(frame.y) || 0,
      width: Math.max(1, Number(frame.width) || cell.frameWidth),
      height: Math.max(1, Number(frame.height) || cell.frameHeight),
    });
  }
  const positions = {};
  let cursor = 0;
  for (const shot of board?.shots ?? []) {
    if (index.byShot.has(shot.id)) continue;
    let slot = cursor;
    let rect = null;
    for (;;) {
      const x = baseX + (slot % cell.columns) * stepX;
      const y = baseY + Math.floor(slot / cell.columns) * stepY;
      rect = { x, y: y + cell.headerHeight, width: cell.frameWidth, height: cell.frameHeight };
      if (!occupied.some((taken) => intersects(taken, rect))) break;
      slot += 1;
    }
    occupied.push(rect);
    positions[shot.id] = rect;
    cursor = slot + 1;
  }
  let output = null;
  if (index.outputs.length === 0) {
    const slot = cursor;
    const x = baseX + (slot % cell.columns) * stepX;
    const y = baseY + Math.floor(slot / cell.columns) * stepY + cell.headerHeight;
    output = { x, y, width: cell.frameWidth, height: cell.frameHeight };
  }
  return { positions, output, origin: { x: baseX, y: baseY }, cell, bounds };
}

function metadataPatch(shot, index, board, frame) {
  const meta = frameMetadataForShot(shot, index, board);
  const patch = {
    [F.BOARD]: board?.id ?? frame?.[F.BOARD] ?? null,
    [F.SHOT]: shot.id,
    [F.ROLE]: R.SHOT,
    [F.INDEX]: index,
    [F.STATE]: meta.state,
    [F.VERSION]: meta.versionHash,
    [F.START]: meta.start,
    [F.END]: meta.end,
    [F.PREVIEW]: meta.preview,
    name: meta.label,
  };
  return patch;
}

function changedPatch(frame, patch) {
  const changed = {};
  for (const [key, value] of Object.entries(patch)) {
    const current = frame?.[key] ?? null;
    const next = value ?? null;
    if (current !== next) changed[key] = value;
  }
  return changed;
}

function shotFrameDescriptor({ id, shot, index, board, rect }) {
  const patch = metadataPatch(shot, index, board, null);
  return {
    id,
    kind: "group",
    frame: true,
    isFrame: true,
    containerType: "frame",
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    fill: "#000000",
    fillOpacity: 1,
    parentId: null,
    locked: false,
    [F.EDIT]: 0,
    [F.SYNCED_EDIT]: 0,
    ...patch,
  };
}

function outputFrameDescriptor({ id, board, rect }) {
  return {
    id,
    kind: "group",
    frame: true,
    isFrame: true,
    containerType: "frame",
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    fill: "#000000",
    fillOpacity: 1,
    parentId: null,
    locked: false,
    [F.BOARD]: board?.id ?? null,
    [F.ROLE]: R.OUTPUT,
    name: outputFrameName(board),
  };
}

/** The result Frame says Poster until a playable movie exists, then Film. */
export function outputFrameName(board, movie = null) {
  const total = shotTimeline(board?.shots).at(-1)?.endTimecode.slice(0, 5) ?? "00:00";
  return `${movie?.url ? "Film" : "Poster"} · ${total}`;
}

/**
 * One sync pass.
 *
 * placeMissing=false (default) only reports missing shots: opening an old
 * project never mutates the canvas. placeMissing=true is the explicit
 * "put this Storyboard on the canvas" action.
 */
export function planStoryboardCanvasSync({
  board = {},
  nodes = [],
  boardId = board?.id ?? null,
  layout = STORYBOARD_CANVAS_LAYOUT,
  placeMissing = false,
  origin = null,
} = {}) {
  const index = indexStoryboardFrames(nodes, { boardId });
  const shotIds = new Set((board?.shots ?? []).map((shot) => shot?.id).filter(Boolean));
  const layoutPlan = planStoryboardLayout({ board, nodes, boardId, layout, origin });
  const inserts = [];
  const updates = [];
  const unchanged = [];
  const missing = [];
  const canvasEdits = [];
  const staleEdits = [];
  const usedIds = new Set((nodes ?? []).map((node) => node?.id).filter(Boolean));
  const insertIds = new Set();

  (board?.shots ?? []).forEach((shot, position) => {
    if (!shot?.id) return;
    const frame = index.byShot.get(shot.id) ?? null;
    if (!frame) {
      missing.push(shot.id);
      if (!placeMissing) return;
      let id = shotFrameNodeId(boardId, shot.id);
      for (let suffix = 2; usedIds.has(id) || insertIds.has(id); suffix += 1) {
        id = `${shotFrameNodeId(boardId, shot.id)}-${suffix}`;
      }
      insertIds.add(id);
      inserts.push({
        id,
        shotId: shot.id,
        node: shotFrameDescriptor({
          id,
          shot,
          index: position,
          board,
          rect: layoutPlan.positions[shot.id] ?? {
            x: layoutPlan.origin.x,
            y: layoutPlan.origin.y,
            width: layoutPlan.cell.frameWidth,
            height: layoutPlan.cell.frameHeight,
          },
        }),
      });
      return;
    }
    const patch = changedPatch(frame, metadataPatch(shot, position, board, frame));
    if (Object.keys(patch).length > 0) {
      updates.push({ id: frame.id, shotId: shot.id, patch, reason: "metadata" });
    } else {
      unchanged.push(frame.id);
    }
    const edit = Number(frame[F.EDIT]) || 0;
    const synced = Number(frame[F.SYNCED_EDIT]) || 0;
    // A canvas edit is only authoritative for the board version it was drawn
    // against. After a board edit the stale signal is retired, never applied
    // over the newer shot (revision safety).
    if (edit > synced) {
      const currentVersion = shot.versionHash ?? null;
      if ((frame[F.VERSION] ?? null) === currentVersion) {
        canvasEdits.push({ shotId: shot.id, frameId: frame.id, edit, synced });
      } else {
        staleEdits.push({ shotId: shot.id, frameId: frame.id, edit, synced, frameVersion: frame[F.VERSION] ?? null, boardVersion: currentVersion });
        const retire = { [F.SYNCED_EDIT]: edit };
        const existing = updates.find((entry) => entry.id === frame.id);
        if (existing) Object.assign(existing.patch, retire);
        else updates.push({ id: frame.id, shotId: shot.id, patch: retire, reason: "stale-edit" });
      }
    }
  });

  const orphans = [];
  for (const [shotId, frame] of index.byShot) {
    if (!shotIds.has(shotId)) orphans.push({ shotId, frameId: frame.id });
  }

  let output = null;
  if (index.outputs.length === 0 && placeMissing) {
    let id = outputFrameNodeId(boardId);
    for (let suffix = 2; usedIds.has(id) || insertIds.has(id); suffix += 1) {
      id = `${outputFrameNodeId(boardId)}-${suffix}`;
    }
    insertIds.add(id);
    output = {
      id,
      node: outputFrameDescriptor({
        id,
        board,
        rect: layoutPlan.output ?? {
          x: layoutPlan.origin.x,
          y: layoutPlan.origin.y,
          width: layoutPlan.cell.frameWidth,
          height: layoutPlan.cell.frameHeight,
        },
      }),
    };
  }

  return {
    schema: STORYBOARD_CANVAS_SCHEMA,
    version: STORYBOARD_CANVAS_VERSION,
    boardId,
    placeMissing,
    inserts,
    updates,
    unchanged,
    missing,
    orphans,
    duplicates: index.duplicates,
    canvasEdits,
    staleEdits,
    output,
    layout: layoutPlan,
  };
}

/** Explicit, user-initiated placement: the only path that creates Frames. */
export function planExplicitStoryboardPlacement(options = {}) {
  return planStoryboardCanvasSync({ ...options, placeMissing: true });
}

/**
 * Apply a plan to a node list. Pure and idempotent: an empty plan returns the
 * same array reference so ReactFlow never re-renders for nothing.
 */
export function applyStoryboardCanvasPlan(nodes = [], plan = {}) {
  const updates = new Map((plan.updates ?? []).map((entry) => [entry.id, entry.patch]));
  const insertNodes = (plan.inserts ?? []).map((entry) => entry.node);
  if (plan.output?.node) insertNodes.push(plan.output.node);
  if (updates.size === 0 && insertNodes.length === 0) return nodes;
  const next = (nodes ?? []).map((node) => {
    const patch = updates.get(node?.id);
    if (!patch) return node;
    return { ...node, ...patch };
  });
  return [...next, ...insertNodes];
}

/** Drag a Frame: geometry only. The board's timing is never touched. */
export function moveShotFrame(nodes = [], frameId, { x, y } = {}) {
  const nextX = finite(x);
  const nextY = finite(y);
  if (nextX === null || nextY === null) return nodes;
  let changed = false;
  const next = (nodes ?? []).map((node) => {
    if (node?.id !== frameId) return node;
    if (node.x === nextX && node.y === nextY) return node;
    changed = true;
    return { ...node, x: nextX, y: nextY };
  });
  return changed ? next : nodes;
}

/** Canvas edited a shot Frame: raise a one-shot signal for the board owner. */
export function markShotFrameEdited(nodes = [], frameId, { amount = 1 } = {}) {
  const step = Math.max(1, Math.round(Number(amount) || 1));
  return (nodes ?? []).map((node) =>
    node?.id === frameId && isShotFrame(node)
      ? { ...node, [F.EDIT]: (Number(node[F.EDIT]) || 0) + step }
      : node,
  );
}

/** The board consumed the canvas edit: no signal remains, so no update loop. */
export function markShotFrameSynced(nodes = [], frameId) {
  return (nodes ?? []).map((node) =>
    node?.id === frameId
      ? { ...node, [F.SYNCED_EDIT]: Number(node[F.EDIT]) || 0 }
      : node,
  );
}

/**
 * Consume canvas edit signals: patch the board (preview/generation input) and
 * clear each signal in the same pass. `patchForShot(edit, board)` returns the
 * shot patch the canvas change implies (for example a new thumbnail); a null
 * patch still clears the signal. Returns the same board/nodes when nothing
 * changed.
 */
export function consumeCanvasEdits({ board, nodes, plan, patchForShot = () => null, now } = {}) {
  let nextBoard = board;
  let nextNodes = nodes;
  const actions = [];
  const byId = new Map((nextNodes ?? []).map((node) => [node?.id, node]));
  for (const edit of plan?.canvasEdits ?? []) {
    const frame = byId.get(edit.frameId);
    // Already consumed (or the Frame vanished): never patch the board twice.
    if (!frame || (Number(frame[F.EDIT]) || 0) <= (Number(frame[F.SYNCED_EDIT]) || 0)) continue;
    const patch = patchForShot(edit, nextBoard);
    if (patch && Object.keys(patch).length > 0) {
      const action = { type: "shot_patch", shotId: edit.shotId, patch };
      const reduced = boardReducer(nextBoard, action, now);
      if (reduced !== nextBoard) {
        actions.push(action);
        nextBoard = reduced;
      }
    }
    nextNodes = markShotFrameSynced(nextNodes, edit.frameId);
  }
  return { board: nextBoard, nodes: nextNodes, actions };
}

/** Selection/taskbar summary. Stable ids, no timing mutation. */
export function storyboardFrameSummary(nodes = [], board = {}) {
  const index = indexStoryboardFrames(nodes, { boardId: board?.id ?? null });
  const timeline = new Map(shotTimeline(board?.shots).map((entry) => [entry.shotId, entry]));
  return {
    boardId: board?.id ?? null,
    totalSeconds: [...timeline.values()].at(-1)?.end ?? 0,
    shots: (board?.shots ?? []).map((shot, position) => ({
      shotId: shot.id,
      index: position,
      frameId: index.byShot.get(shot.id)?.id ?? null,
      start: timeline.get(shot.id)?.start ?? 0,
      end: timeline.get(shot.id)?.end ?? 0,
      duration: timeline.get(shot.id)?.duration ?? 0,
      state: shot.state,
    })),
    outputFrameId: index.outputs[0] ?? null,
    orphans: [...index.byShot]
      .filter(([shotId]) => !(board?.shots ?? []).some((shot) => shot.id === shotId))
      .map(([shotId, frame]) => ({ shotId, frameId: frame.id })),
    duplicates: index.duplicates,
  };
}

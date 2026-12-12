/**
 * Storyboard <-> canvas controller: the runtime integration itself, without
 * React.
 *
 * The hook (editor_hooks/use_storyboard_canvas_link.js) only wires this to the
 * focused editor page. Every write goes through the engine's `setDoc`, which is
 * one undoable history entry, so undo/redo and `.voo` persistence keep working
 * without special cases.
 *
 * Contract:
 * - place()  explicit user action; the only path that creates Frames.
 * - sync()   idempotent board -> canvas metadata/content and canvas -> board
 *            edit signal; never generates or submits anything.
 * - setMovie() hands a rendered movie to the separate result Frame.
 */
import {
  STORYBOARD_FRAME_FIELD,
  applyStoryboardCanvasPlan,
  consumeCanvasEdits,
  indexStoryboardFrames,
  markShotFrameEdited,
  outputFrameName,
  planExplicitStoryboardPlacement,
  planStoryboardCanvasSync,
} from "./storyboard_canvas_link.js";
import {
  frameContentFingerprint,
  frameDescendants,
  isNewContentEdit,
  outputFrameChildren,
  rememberContentHash,
  shotFrameChildren,
  upsertFrameChildren,
} from "./storyboard_canvas_scene.js";

const F = STORYBOARD_FRAME_FIELD;

function findShot(board, shotId) {
  return (board?.shots ?? []).find((shot) => shot?.id === shotId) ?? null;
}

function sameList(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((item, index) => item === b[index]);
}

function mapNodes(nodes, mapNode) {
  let changed = false;
  const next = (nodes ?? []).map((node) => {
    const mapped = mapNode(node);
    if (mapped !== node) changed = true;
    return mapped;
  });
  return changed ? next : nodes;
}

function withContentMeta(nodes, frameId, { remember = false, reset = false } = {}) {
  const fingerprint = frameContentFingerprint(nodes, frameId);
  return mapNodes(nodes, (node) => {
    if (node?.id !== frameId) return node;
    const history = reset
      ? [fingerprint]
      : remember
        ? rememberContentHash(node[F.CONTENT_HISTORY], fingerprint)
        : node[F.CONTENT_HISTORY] ?? [fingerprint];
    if (node[F.CONTENT] === fingerprint && sameList(node[F.CONTENT_HISTORY], history)) {
      return node;
    }
    return { ...node, [F.CONTENT]: fingerprint, [F.CONTENT_HISTORY]: history };
  });
}

function withFrameMeta(nodes, frameId, patch) {
  return mapNodes(nodes, (node) => {
    if (node?.id !== frameId) return node;
    const changed = Object.entries(patch).some(([key, value]) => node[key] !== value);
    return changed ? { ...node, ...patch } : node;
  });
}

function previewPatch(nodes, frameId, board) {
  const preview = frameDescendants(nodes, frameId).find(
    (node) => node?.storyboardChildRole === "preview" && node?.src,
  );
  if (!preview?.src) return null;
  const shot = findShot(board, preview.storyboardShotId);
  if (shot && shot.thumbnail === preview.src) return null;
  return { thumbnail: preview.src };
}

/** A plan is fresh enough to place itself only right after it was created. */
export function isFreshStoryboardBoard(board, sessionStart, { slackMs = 2000 } = {}) {
  const updated = Number(board?.updatedAt);
  if (!Number.isFinite(updated)) return false;
  return updated >= sessionStart - slackMs;
}

export function createStoryboardCanvasController({
  getEngine,
  getBoard,
  setBoard = () => {},
}) {
  let movie = null;
  let movieSet = false;

  function writeDocument(nextDoc, name) {
    const engine = getEngine();
    if (!engine || !nextDoc) return false;
    engine.setDoc(nextDoc, { name });
    return true;
  }

  /** Explicit user action; also the old-document path. Idempotent. */
  function place() {
    const engine = getEngine();
    const board = getBoard();
    if (!engine || !board?.shots?.length) return null;
    const document = engine.getDocument();
    const plan = planExplicitStoryboardPlacement({
      board,
      nodes: document.nodes,
    });
    let nodes = applyStoryboardCanvasPlan(document.nodes, plan);
    for (const [shotId, frame] of indexStoryboardFrames(nodes, {
      boardId: board.id,
    }).byShot) {
      const shot = findShot(board, shotId);
      if (!shot) continue;
      const index = board.shots.indexOf(shot);
      nodes = upsertFrameChildren(
        nodes,
        frame.id,
        shotFrameChildren({ frame, shot, index, board, nodes }),
      );
      nodes = withContentMeta(nodes, frame.id, { reset: true });
    }
    for (const outputId of indexStoryboardFrames(nodes, {
      boardId: board.id,
    }).outputs) {
      const frame = nodes.find((node) => node?.id === outputId);
      if (!frame) continue;
      nodes = upsertFrameChildren(
        nodes,
        outputId,
        outputFrameChildren({ frame, board, movie }),
      );
      nodes = withContentMeta(nodes, outputId, { reset: true });
      nodes = withFrameMeta(nodes, outputId, {
        [F.MOVIE]: movie?.assetId ?? null,
        name: outputFrameName(board, movie),
      });
    }
    if (nodes !== document.nodes) writeDocument({ ...document, nodes }, "storyboard.place");
    return plan;
  }

  /** Idempotent reconciliation: board wins on version change, canvas edits win otherwise. */
  function sync() {
    const engine = getEngine();
    const board = getBoard();
    if (!engine || !board?.shots?.length) return null;
    const document = engine.getDocument();
    let nodes = document.nodes;
    let nextBoard = board;

    const firstPlan = planStoryboardCanvasSync({ board, nodes });
    // Frames whose board version changed in this pass: refresh their layers,
    // unless the change came from a canvas edit (then the user's content wins).
    const versionChanged = new Set(
      firstPlan.updates
        .filter((entry) => entry.patch[F.VERSION] !== undefined)
        .map((entry) => entry.id),
    );

    // A content change is a canvas edit only when it is new (undo/redo of a
    // known state is not) and the Frame still belongs to the board version it
    // was drawn against. Decided on the pre-sync document, so a stale signal
    // retired in this pass can never come back as a fresh edit.
    const edits = [];
    for (const [shotId, frame] of indexStoryboardFrames(nodes, { boardId: board.id }).byShot) {
      const shot = findShot(board, shotId);
      if (!shot) continue;
      if ((frame[F.VERSION] ?? null) !== (shot.versionHash ?? null)) continue;
      const fingerprint = frameContentFingerprint(nodes, frame.id);
      if (isNewContentEdit(frame, fingerprint)) {
        edits.push({ frameId: frame.id, shotId, fingerprint });
      }
    }

    nodes = applyStoryboardCanvasPlan(nodes, firstPlan);

    if (edits.length > 0) {
      for (const edit of edits) nodes = markShotFrameEdited(nodes, edit.frameId);
      const consumed = consumeCanvasEdits({
        board,
        nodes,
        plan: planStoryboardCanvasSync({ board, nodes }),
        patchForShot: (entry) => previewPatch(nodes, entry.frameId, board),
      });
      nextBoard = consumed.board;
      nodes = consumed.nodes;
      // Patch the Frame to the board's new version before the content pass, so
      // the frame is not refreshed over the user's own edit.
      nodes = applyStoryboardCanvasPlan(
        nodes,
        planStoryboardCanvasSync({ board: nextBoard, nodes }),
      );
      for (const edit of edits) {
        nodes = withContentMeta(nodes, edit.frameId, { remember: true });
        versionChanged.delete(edit.frameId);
      }
      if (nextBoard !== board) setBoard(nextBoard);
    }

    for (const [shotId, frame] of indexStoryboardFrames(nodes, {
      boardId: nextBoard.id,
    }).byShot) {
      const shot = findShot(nextBoard, shotId);
      if (!shot) continue;
      const hasContent = frameDescendants(nodes, frame.id).length > 0;
      if (hasContent && !versionChanged.has(frame.id)) continue;
      const index = nextBoard.shots.indexOf(shot);
      nodes = upsertFrameChildren(
        nodes,
        frame.id,
        shotFrameChildren({ frame, shot, index, board: nextBoard, nodes }),
      );
      nodes = withContentMeta(nodes, frame.id, { reset: true });
    }

    // The result Frame stays separate and keeps its own playable movie.
    for (const outputId of indexStoryboardFrames(nodes, {
      boardId: nextBoard.id,
    }).outputs) {
      const frame = nodes.find((node) => node?.id === outputId);
      if (!frame) continue;
      const existingVideo = frameDescendants(nodes, outputId).find(
        (node) => node.kind === "video",
      );
      const movieChanged =
        movieSet &&
        ((frame[F.MOVIE] ?? null) !== (movie?.assetId ?? null) ||
          (existingVideo?.src ?? null) !== (movie?.url ?? null));
      if (!movieChanged && frameDescendants(nodes, outputId).length > 0) continue;
      nodes = upsertFrameChildren(
        nodes,
        outputId,
        outputFrameChildren({ frame, board: nextBoard, movie }),
      );
      nodes = withContentMeta(nodes, outputId, { reset: true });
      nodes = withFrameMeta(nodes, outputId, {
        [F.MOVIE]: movie?.assetId ?? null,
        name: outputFrameName(board, movie),
      });
    }

    if (nodes !== document.nodes) writeDocument({ ...document, nodes }, "storyboard.sync");
    return { board: nextBoard, changed: nodes !== document.nodes };
  }

  /** Hand the rendered movie to the separate result Frame (one history entry). */
  function setMovie(next) {
    movie = next ?? null;
    movieSet = true;
    const engine = getEngine();
    const board = getBoard();
    if (!engine || !board?.shots?.length) return;
    const document = engine.getDocument();
    let nodes = document.nodes;
    for (const outputId of indexStoryboardFrames(nodes, { boardId: board.id }).outputs) {
      const frame = nodes.find((node) => node?.id === outputId);
      if (!frame) continue;
      nodes = upsertFrameChildren(
        nodes,
        outputId,
        outputFrameChildren({ frame, board, movie }),
      );
      nodes = withContentMeta(nodes, outputId, { reset: true });
      nodes = withFrameMeta(nodes, outputId, {
        [F.MOVIE]: movie?.assetId ?? null,
        name: outputFrameName(board, movie),
      });
    }
    if (nodes !== document.nodes) writeDocument({ ...document, nodes }, "storyboard.result");
  }

  function summary() {
    const engine = getEngine();
    const board = getBoard();
    if (!engine || !board) return null;
    const nodes = engine.getDocument().nodes;
    const index = indexStoryboardFrames(nodes, { boardId: board.id });
    const plan = planStoryboardCanvasSync({ board, nodes });
    return {
      boardId: board.id,
      shots: board.shots.length,
      frames: index.byShot.size,
      outputs: index.outputs.length,
      orphans: plan.orphans,
      duplicates: plan.duplicates,
      canvasEdits: plan.canvasEdits,
      staleEdits: plan.staleEdits,
      movie: movie?.assetId ?? null,
    };
  }

  return { place, sync, setMovie, summary };
}

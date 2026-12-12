import { describe, expect, it } from "vitest";
import { NOIR_PERFUME_SHOTS } from "../fixtures/storyboard_planning_noir.js";
import {
  STORYBOARD_FRAME_FIELD as F,
  applyStoryboardCanvasPlan,
  indexStoryboardFrames,
  planExplicitStoryboardPlacement,
  shotFrameNodeId,
} from "../../src/canvas/storyboard/storyboard_canvas_link.js";
import { createBoard } from "../../src/canvas/storyboard/storyboard_state.js";
import {
  STORYBOARD_CHILD_ROLE,
  STORYBOARD_CONTENT_HISTORY_LIMIT,
  frameContentFingerprint,
  frameDescendants,
  isNewContentEdit,
  movieFromFrame,
  moveFrameSubtree,
  outputFrameChildren,
  outputFrameNode,
  rememberContentHash,
  shotChildNodeId,
  shotFrameChildren,
  shotFrameNode,
  upsertFrameChildren,
} from "../../src/canvas/storyboard/storyboard_canvas_scene.js";

const BOARD_ID = "noir-board";

function noirBoard() {
  return createBoard({
    id: BOARD_ID,
    mode: "video_model",
    shots: NOIR_PERFUME_SHOTS.map((shot, index) => ({
      ...shot,
      state: "ready",
      thumbnail: `data:image/png;base64,NOIR${index}`,
    })),
  });
}

function placed(board = noirBoard()) {
  const plan = planExplicitStoryboardPlacement({ board, nodes: [] });
  const nodes = applyStoryboardCanvasPlan([], plan);
  const index = indexStoryboardFrames(nodes, { boardId: BOARD_ID });
  return { board, plan, nodes, index };
}

function frameFor(nodes, board, shotIndex = 0) {
  const shot = board.shots[shotIndex];
  return nodes.find((node) => node.id === shotFrameNodeId(board.id, shot.id));
}

describe("storyboard canvas scene", () => {
  it("builds exactly one 16:9 output layer per shot Frame", () => {
    const { board, nodes } = placed();
    const frame = frameFor(nodes, board, 0);
    const children = shotFrameChildren({
      frame,
      shot: board.shots[0],
      index: 0,
      board,
      nodes,
    });
    expect(children.map((child) => child.id)).toEqual([
      shotChildNodeId(frame.id, STORYBOARD_CHILD_ROLE.PREVIEW),
    ]);
    for (const child of children) {
      expect(child.parentId).toBe(frame.id);
      expect(child.storyboardBoardId).toBe(BOARD_ID);
      expect(child.storyboardShotId).toBe(board.shots[0].id);
    }
    const preview = children[0];
    expect(preview.kind).toBe("image");
    expect(preview.src).toBe("data:image/png;base64,NOIR0");
    // The layer fills the Frame exactly, and the Frame is 16:9 like the source.
    expect(preview.width / preview.height).toBeCloseTo(16 / 9, 5);
    expect(preview.width).toBe(frame.width);
    expect(preview.height).toBe(frame.height);
    expect(frame.width / frame.height).toBeCloseTo(16 / 9, 5);
  });

  it("falls back to a placeholder when the shot has no still", () => {
    const { board, nodes } = placed();
    const frame = frameFor(nodes, board, 0);
    const shot = { ...board.shots[0], thumbnail: null, action: "" };
    const children = shotFrameChildren({ frame, shot, index: 0, board, nodes });
    expect(children).toHaveLength(1);
    expect(children[0].kind).toBe("rect");
  });

  it("keeps the result Frame separate: a playable video when a movie exists", () => {
    const { board, nodes } = placed();
    const frame = nodes.find(
      (node) => node.id === indexStoryboardFrames(nodes, { boardId: BOARD_ID }).outputs[0],
    );
    const movie = { assetId: "storyboard-movie:noir", url: "blob:movie" };
    const children = outputFrameChildren({ frame, board, movie });
    const result = children.find(
      (child) => child.storyboardChildRole === STORYBOARD_CHILD_ROLE.RESULT,
    );
    expect(result.kind).toBe("video");
    expect(result.src).toBe("blob:movie");
    expect(result.assetId).toBe("storyboard-movie:noir");

    const without = outputFrameChildren({ frame, board, movie: null });
    const poster = without.find(
      (child) => child.storyboardChildRole === STORYBOARD_CHILD_ROLE.RESULT,
    );
    expect(poster.kind).toBe("image");
    expect(poster.src).toBe("data:image/png;base64,NOIR4");
  });

  it("creates Frame containers with storyboard roles", () => {
    const { board, nodes } = placed();
    const shotFrame = frameFor(nodes, board);
    expect(shotFrame.isFrame).toBe(true);
    expect(shotFrame[F.ROLE]).toBe("shot");
    const output = outputFrameNode({
      id: "out",
      board,
      rect: { x: 0, y: 0, width: 320, height: 180 },
    });
    expect(output[F.ROLE]).toBe("output");
    expect(output.isFrame).toBe(true);
  });

  it("upserts children idempotently and keeps user layers", () => {
    const { board, nodes } = placed();
    const frame = frameFor(nodes, board);
    const children = shotFrameChildren({ frame, shot: board.shots[0], index: 0, board, nodes });
    const once = upsertFrameChildren(nodes, frame.id, children);
    expect(once).not.toBe(nodes);
    const twice = upsertFrameChildren(once, frame.id, children);
    expect(twice).toBe(once);

    const userLayer = {
      id: "user-note",
      parentId: frame.id,
      kind: "text",
      text: "keep me",
      x: 1,
      y: 1,
      width: 0,
      height: 0,
    };
    const withUser = [...once, userLayer];
    const refreshed = upsertFrameChildren(withUser, frame.id, children);
    expect(refreshed).toBe(withUser);
    const withoutChildren = upsertFrameChildren(withUser, frame.id, []);
    expect(withoutChildren.some((node) => node.id === "user-note")).toBe(true);
    expect(
      withoutChildren.some(
        (node) => node.storyboardChildRole === STORYBOARD_CHILD_ROLE.PREVIEW,
      ),
    ).toBe(false);
  });

  it("fingerprints children, not the Frame geometry", () => {
    const { board, nodes } = placed();
    const frame = frameFor(nodes, board);
    const children = shotFrameChildren({ frame, shot: board.shots[0], index: 0, board, nodes });
    const withChildren = upsertFrameChildren(nodes, frame.id, children);
    const before = frameContentFingerprint(withChildren, frame.id);
    const moved = withChildren.map((node) =>
      node.id === frame.id ? { ...node, x: node.x + 40, y: node.y + 20 } : node,
    );
    expect(frameContentFingerprint(moved, frame.id)).toBe(before);
    const edited = moved.map((node) =>
      node.id === shotChildNodeId(frame.id, STORYBOARD_CHILD_ROLE.PREVIEW)
        ? { ...node, src: "data:image/png;base64,EDITED" }
        : node,
    );
    expect(frameContentFingerprint(edited, frame.id)).not.toBe(before);
  });

  it("treats a known fingerprint as history, not a new edit", () => {
    const { board, nodes } = placed();
    const frame = frameFor(nodes, board);
    const fingerprint = "fnv1a-1";
    expect(isNewContentEdit({ [F.CONTENT]: fingerprint, [F.CONTENT_HISTORY]: [] }, fingerprint)).toBe(false);
    expect(isNewContentEdit({ [F.CONTENT]: "fnv1a-0", [F.CONTENT_HISTORY]: [fingerprint] }, fingerprint)).toBe(false);
    expect(isNewContentEdit({ [F.CONTENT]: "fnv1a-0", [F.CONTENT_HISTORY]: [] }, fingerprint)).toBe(true);
  });

  it("bounds the remembered content history", () => {
    let history = [];
    for (let index = 0; index < STORYBOARD_CONTENT_HISTORY_LIMIT + 8; index += 1) {
      history = rememberContentHash(history, `h${index}`);
    }
    expect(history).toHaveLength(STORYBOARD_CONTENT_HISTORY_LIMIT);
    expect(history.at(-1)).toBe(`h${STORYBOARD_CONTENT_HISTORY_LIMIT + 7}`);
    expect(rememberContentHash(history, history.at(-1))).toBe(history);
  });

  it("moves a Frame together with its children", () => {
    const { board, nodes } = placed();
    const frame = frameFor(nodes, board);
    const children = shotFrameChildren({ frame, shot: board.shots[0], index: 0, board, nodes });
    const withChildren = upsertFrameChildren(nodes, frame.id, children);
    const moved = moveFrameSubtree(withChildren, frame.id, { x: frame.x + 100, y: frame.y + 50 });
    const nextFrame = moved.find((node) => node.id === frame.id);
    expect(nextFrame.x).toBe(frame.x + 100);
    for (const child of frameDescendants(moved, frame.id)) {
      const original = withChildren.find((node) => node.id === child.id);
      expect(child.x - original.x).toBe(100);
      expect(child.y - original.y).toBe(50);
    }
    expect(moveFrameSubtree(moved, frame.id, { x: nextFrame.x, y: nextFrame.y })).toBe(moved);
  });

  it("reads the movie layer back from the result Frame", () => {
    const { board, nodes } = placed();
    const outputId = indexStoryboardFrames(nodes, { boardId: BOARD_ID }).outputs[0];
    const frame = nodes.find((node) => node.id === outputId);
    const children = outputFrameChildren({
      frame,
      board,
      movie: { assetId: "storyboard-movie:noir", url: "blob:movie" },
    });
    const withMovie = upsertFrameChildren(nodes, outputId, children);
    expect(movieFromFrame(withMovie, outputId)).toEqual({
      assetId: "storyboard-movie:noir",
      src: "blob:movie",
    });
  });
});

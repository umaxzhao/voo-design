import { afterEach, describe, expect, it, vi } from "vitest";
import {
  editStoryboard,
  STORYBOARD_TOOL_EXECUTORS,
} from "../../src/canvas/agent/canvas_tools_storyboard.js";
import { NOIR_PERFUME_EXAMPLE } from "../fixtures/storyboard_planning_noir.js";
import {
  STORYBOARD_POSTCHECK_STATUS,
  buildStoryboardPlan,
} from "../../src/canvas/agent/storyboard_planning.js";
import { normalizeShot } from "../../src/canvas/storyboard/storyboard_model.js";
import { applyStoryboardOperation } from "../../src/canvas/storyboard/storyboard_operations.js";

if (typeof globalThis.window === "undefined") globalThis.window = {};
afterEach(() => {
  delete globalThis.window.__vooStoryboard;
});

const board = () => ({
  boardId: "board-1",
  mode: "video_model",
  modeChosen: true,
  output: { aspect: "16:9", quality: "1080p" },
  shots: [
    {
      index: 0,
      id: "shot-a",
      state: "approved",
      duration: 4,
      hasVideo: true,
      versionHash: "hash-a",
      approval: { valid: true, versionHash: "hash-a" },
    },
    {
      index: 1,
      id: "shot-b",
      state: "completed",
      duration: 3,
      hasVideo: true,
      versionHash: "hash-b",
      approval: { valid: true, versionHash: "hash-b" },
    },
  ],
  canUndo: false,
  canRedo: false,
});

describe("storyboard planning operations", () => {
  it("builds the NOIR plan without touching the bridge", async () => {
    const edit = vi.fn();
    globalThis.window.__vooStoryboard = { edit };
    const result = await editStoryboard({ op: "plan", ...NOIR_PERFUME_EXAMPLE });
    expect(result.ok).toBe(true);
    expect(result.shots).toHaveLength(5);
    expect(result.totalSeconds).toBe(15);
    expect(result.aspectRatio).toBe("16:9");
    expect(result.requiresUserApproval).toBe(true);
    expect(edit).not.toHaveBeenCalled();
  });

  it("revises one shot by stable id and flags the plan for re-approval", async () => {
    const plan = buildStoryboardPlan({ ...NOIR_PERFUME_EXAMPLE });
    const result = await editStoryboard({
      op: "revise",
      plan,
      targetId: "noir-04",
      duration: 5,
      continuity: ["black glass bottle", "gold cap", "marble"],
    });
    expect(result.plan.shots.find((shot) => shot.id === "noir-04").duration).toBe(5);
    expect(result.continuityImpact.removed).toContain("smoke");
    expect(result.requiresUserApproval).toBe(true);
    expect(result.resubmit).toBe(false);
  });

  it("reads the board for post-check and never resubmits", async () => {
    const edit = vi.fn(async (operation) =>
      operation.op === "read" ? board() : { ...board(), canUndo: true },
    );
    globalThis.window.__vooStoryboard = { edit };
    const plan = {
      aspectRatio: "16:9",
      shots: [
        { id: "shot-a", duration: 4, subject: "bottle", motion: "push in" },
        { id: "shot-b", duration: 3, subject: "cap", motion: "orbit" },
      ],
    };
    const result = await editStoryboard({
      op: "postcheck",
      plan,
      capabilities: { frames: true },
      observations: {
        "shot-a": { frame: { subject: "bottle", objects: [], continuity: [] } },
        "shot-b": { frame: { subject: "cap", objects: [], continuity: [] } },
      },
    });
    expect(edit).toHaveBeenCalledWith({ op: "read" });
    expect(result.boardId).toBe("board-1");
    expect(result.resubmit).toBe(false);
    expect(result.shots[0].checks.motion).toBe(STORYBOARD_POSTCHECK_STATUS.UNAVAILABLE);
    expect(result.shots[0].checks.duration).toBe(STORYBOARD_POSTCHECK_STATUS.VIDEO);
  });

  it("reports a closed Storyboard for post-check", async () => {
    await expect(editStoryboard({ op: "postcheck" })).rejects.toMatchObject({
      code: "STORYBOARD_NOT_OPEN",
    });
  });
});

describe("targeted storyboard edits by stable id", () => {
  it("resolves a stable shot id to the current index before forwarding", async () => {
    const edit = vi.fn(async (operation) =>
      operation.op === "read"
        ? board()
        : { ...board(), canUndo: true },
    );
    globalThis.window.__vooStoryboard = { edit };
    await editStoryboard({ op: "trim", target: "shot-b", outPoint: 2 });
    expect(edit).toHaveBeenNthCalledWith(1, { op: "read" });
    expect(edit).toHaveBeenNthCalledWith(2, { op: "trim", index: 1, outPoint: 2 });
  });

  it("maps a move target to the from index and accepts a stable to id", async () => {
    const edit = vi.fn(async (operation) =>
      operation.op === "read" ? board() : { ...board(), canUndo: true },
    );
    globalThis.window.__vooStoryboard = { edit };
    await editStoryboard({ op: "move", target: "shot-b", to: "shot-a" });
    expect(edit).toHaveBeenNthCalledWith(2, { op: "move", from: 1, to: 0 });
  });

  it("rejects an unknown stable id before any edit", async () => {
    const edit = vi.fn(async () => board());
    globalThis.window.__vooStoryboard = { edit };
    await expect(editStoryboard({ op: "caption", target: "shot-z", text: "Hi" }))
      .rejects.toMatchObject({ code: "SHOT_NOT_FOUND" });
    expect(edit).toHaveBeenCalledTimes(1);
  });

  it("applies a targeted trim through the real storyboard operation model", async () => {
    let shots = [
      normalizeShot({ id: "shot-a", duration: 5, videoAsset: { url: "blob:a", duration: 10 } }),
      normalizeShot({ id: "shot-b", duration: 5, videoAsset: { url: "blob:b", duration: 10 } }),
    ];
    const read = () => ({
      shots: shots.map((shot, index) => ({
        index,
        id: shot.id,
        duration: shot.duration,
        inPoint: shot.inPoint,
        outPoint: shot.outPoint,
        hasVideo: Boolean(shot.videoAsset?.url),
      })),
      canUndo: false,
      canRedo: false,
    });
    const edit = vi.fn(async (operation) => {
      if (operation.op === "read") return read();
      shots = applyStoryboardOperation(shots, operation);
      return read();
    });
    globalThis.window.__vooStoryboard = { edit };
    await editStoryboard({ op: "trim", target: "shot-b", inPoint: 1, outPoint: 4 });
    expect(shots[1]).toMatchObject({ id: "shot-b", inPoint: 1, outPoint: 4 });
    expect(shots[0]).toMatchObject({ id: "shot-a", inPoint: 0, outPoint: null });
    expect(edit).toHaveBeenNthCalledWith(2, {
      op: "trim",
      index: 1,
      inPoint: 1,
      outPoint: 4,
    });
  });

  it("keeps clip_edit as the same executor", () => {
    expect(STORYBOARD_TOOL_EXECUTORS.clip_edit).toBe(STORYBOARD_TOOL_EXECUTORS.storyboard_edit);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { createShot } from "../../src/canvas/storyboard/storyboard_model.js";
import {
  BOARD_MODE,
  boardReducer,
  createBoard,
  normalizePricing,
} from "../../src/canvas/storyboard/storyboard_state.js";
import {
  boardFromLegacyProject,
  clearBoardFromVooFile,
  clearStoryboardBoard,
  clearStoryboardMovie,
  clearStoryboardProject,
  persistStoryboardMovie,
  persistStoryboardVideo,
  readBoardFromVooFile,
  readStoryboardBoard,
  readStoryboardProject,
  restoreStoryboardMovie,
  restoreStoryboardProject,
  restoreStoryboardBoard,
  saveStoryboardBoard,
  saveStoryboardProject,
  shouldRestoreMovie,
  storyboardSignature,
  storyboardStorageKey,
  writeBoardToVooFile,
} from "../../src/canvas/storyboard/storyboard_project_store.js";
import { decodeVooBinary, encodeVooBinary } from "../../src/canvas/store/voo_binary.js";

const storage = new Map();
vi.stubGlobal("localStorage", {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
});
vi.stubGlobal("URL", {
  createObjectURL: (blob) => `blob:restored-${blob.size}`,
});

afterEach(() => storage.clear());

describe("storyboard project store", () => {
  it("round-trips shot metadata without a dead object URL", () => {
    saveStoryboardProject("canvas-1", [
      {
        id: "shot-1",
        action: "Wide shot",
        state: "generated",
        retryCount: 2,
        videoAsset: { url: "blob:old", assetId: "asset-1", duration: 2, width: 320, height: 180 },
      },
    ]);
    const saved = readStoryboardProject("canvas-1");
    expect(saved.shots[0]).toMatchObject({ id: "shot-1", retryCount: 2, state: "generated" });
    expect(saved.shots[0].videoAsset.url).toBeNull();
    expect(storage.has(storyboardStorageKey("canvas-1"))).toBe(true);
  });

  it("rebuilds the object URL from the stored blob", async () => {
    saveStoryboardProject("canvas-1", [
      { id: "shot-1", videoAsset: { url: null, assetId: "asset-1" } },
    ]);
    const shots = await restoreStoryboardProject("canvas-1", {
      getBlob: async () => new Blob(["video"]),
    });
    expect(shots[0].videoAsset.url).toBe("blob:restored-5");
  });

  it("persists a generated clip under a durable shot key", async () => {
    const put = vi.fn(async () => true);
    const id = await persistStoryboardVideo("canvas-1", "shot-1", new Blob(["x"]), { put });
    expect(id).toBe("storyboard:canvas-1:shot-1");
    expect(put).toHaveBeenCalledWith(id, expect.any(Blob));
  });

  it("clears the project row and its assets", async () => {
    saveStoryboardProject("canvas-1", [{ id: "shot-1", videoAsset: { assetId: "asset-1" } }]);
    const remove = vi.fn(async () => true);
    await clearStoryboardProject("canvas-1", [{ videoAsset: { assetId: "asset-1" } }], { remove });
    expect(storage.has(storyboardStorageKey("canvas-1"))).toBe(false);
    expect(remove).toHaveBeenCalledWith("asset-1");
  });

  it("only restores a movie that matches the current shot order and trims", () => {
    const shots = [{ id: "a", assetHash: "h1", inPoint: 0, outPoint: 2 }];
    const meta = { assetId: "movie-1", shotsSignature: storyboardSignature(shots) };
    expect(shouldRestoreMovie(meta, shots)).toBe(true);
    expect(shouldRestoreMovie(meta, [{ ...shots[0], outPoint: 1 }])).toBe(false);
    expect(shouldRestoreMovie(meta, [shots[0], { id: "b" }])).toBe(false);
    expect(shouldRestoreMovie(meta, shots, { aspect: "9:16", quality: "1080p" })).toBe(false);
  });

  it("persists, restores and clears the final movie", async () => {
    const put = vi.fn(async () => true);
    const saved = await persistStoryboardMovie(
      "canvas-1",
      new Blob(["movie"]),
      { filename: "storyboard.mp4", duration: 1 },
      { put },
    );
    expect(saved.filename).toBe("storyboard.mp4");
    const restored = await restoreStoryboardMovie("canvas-1", {
      getBlob: async () => new Blob(["movie"]),
    });
    expect(restored.filename).toBe("storyboard.mp4");
    expect(restored.url).toBe("blob:restored-5");
    const remove = vi.fn(async () => true);
    await clearStoryboardMovie("canvas-1", { remove });
    expect(remove).toHaveBeenCalledWith("storyboard-movie:canvas-1");
  });
});

describe("storyboard board store v2", () => {
  it("migrates a v1 shot row into a board without inventing a mode", async () => {
    saveStoryboardProject("canvas-1", [
      { id: "shot-1", state: "generated", action: "Wide", videoAsset: { url: null, assetId: "asset-1" } },
      { id: "shot-2", state: "approved", action: "Close" },
    ]);
    const board = readStoryboardBoard("canvas-1");
    expect(board.mode).toBeNull();
    expect(board.modeChosen).toBe(false);
    expect(board.shots.map((shot) => shot.state)).toEqual(["ready", "ready"]);
    expect(board.approvals).toEqual({});
    await clearStoryboardBoard("canvas-1", board, { remove: async () => true });
  });

  it("round-trips mode, approval and retained asset ids, then rebuilds the URL", async () => {
    let board = createBoard({
      id: "canvas-1",
      mode: BOARD_MODE.VIDEO_MODEL,
      pricing: normalizePricing({ video: { amount: 0.1 } }),
      shots: [{ ...createShot({ action: "Door", thumbnail: "data:image/png;base64,AA", duration: 3 }), id: "shot-1" }],
    });
    board = boardReducer(board, { type: "approve", index: 0 });
    board.shots[0].videoAsset = { url: "blob:old", assetId: "asset-1", assetHash: "h1" };
    expect(saveStoryboardBoard("canvas-1", board)).toBe(true);

    const read = readStoryboardBoard("canvas-1");
    expect(read.mode).toBe(BOARD_MODE.VIDEO_MODEL);
    expect(read.modeChosen).toBe(true);
    expect(read.approvals["shot-1"]).toBeDefined();
    expect(read.shots[0].videoAsset.url).toBeNull();
    expect(read.shots[0].videoAsset.assetId).toBe("asset-1");

    const restored = await restoreStoryboardBoard("canvas-1", {
      getBlob: async () => new Blob(["clip"]),
    });
    expect(restored.shots[0].videoAsset.url).toBe("blob:restored-4");
    await clearStoryboardBoard("canvas-1", restored, { remove: async () => true });
  });

  it("writes and reads the board inside the .voo document without touching assets", () => {
    const board = createBoard({
      id: "canvas-1",
      mode: BOARD_MODE.LLM_ANIMATION,
      shots: [{ ...createShot({ action: "Turn", thumbnail: "data:image/png;base64,AA" }), id: "shot-1" }],
    });
    const vooFile = {
      format: "voo-editor",
      version: 2,
      document: { pages: [{ id: "page-1" }] },
      assets: { "asset-1": { id: "asset-1" } },
    };
    const written = writeBoardToVooFile(vooFile, board);
    expect(written.document.pages).toEqual([{ id: "page-1" }]);
    expect(written.assets).toBe(vooFile.assets);
    const read = readBoardFromVooFile(written);
    expect(read.mode).toBe(BOARD_MODE.LLM_ANIMATION);
    expect(read.modeChosen).toBe(true);
    expect(read.shots[0].id).toBe("shot-1");
    expect(clearBoardFromVooFile(written).document.storyboard).toBeUndefined();
  });
});

describe("storyboard document persistence", () => {
  it("keeps two documents isolated", () => {
    const fileA = writeBoardToVooFile(
      { document: {} },
      createBoard({ id: "doc-a", mode: BOARD_MODE.VIDEO_MODEL, shots: [{ ...createShot({ action: "A" }), id: "a-1" }] }),
    );
    const fileB = writeBoardToVooFile(
      { document: {} },
      createBoard({ id: "doc-b", mode: BOARD_MODE.LLM_ANIMATION, shots: [{ ...createShot({ action: "B" }), id: "b-1" }] }),
    );
    const readA = readBoardFromVooFile(fileA);
    const readB = readBoardFromVooFile(fileB);
    expect(readA.id).toBe("doc-a");
    expect(readB.id).toBe("doc-b");
    readA.shots[0].action = "mutated";
    expect(readB.shots[0].action).toBe("B");
  });

  it("reopens a legacy v1 project with its existing clip", () => {
    const board = boardFromLegacyProject({
      shots: [
        {
          ...createShot({ action: "legacy" }),
          id: "legacy-1",
          state: "generated",
          videoAsset: { url: "blob:legacy" },
        },
      ],
    });
    expect(board.mode).toBeNull();
    expect(board.modeChosen).toBe(false);
    expect(board.shots[0].videoAsset.url).toBe("blob:legacy");
  });

  it("roundtrips the board through the .voo binary envelope", () => {
    const board = createBoard({
      id: "doc-a",
      mode: BOARD_MODE.VIDEO_MODEL,
      shots: [{ ...createShot({ action: "A" }), id: "a-1" }],
    });
    const vooFile = writeBoardToVooFile(
      { format: "voo-editor", version: 2, kind: "design", document: { pages: [] }, assets: {} },
      board,
    );
    const decoded = decodeVooBinary(encodeVooBinary(vooFile));
    expect(readBoardFromVooFile(decoded)?.id).toBe("doc-a");
    expect(readBoardFromVooFile(decoded)?.mode).toBe(BOARD_MODE.VIDEO_MODEL);
  });
});

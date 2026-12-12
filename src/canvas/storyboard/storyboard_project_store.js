/**
 * Refresh-safe storyboard state: small shot metadata in localStorage, the
 * generated video blobs in the existing asset store. Object URLs are rebuilt
 * on restore because they do not survive a reload.
 */
import { deleteImage, getImageBlob, putImage } from "../store/db.js";
import { shotCaptionSignature } from "./storyboard_model.js";
import {
  deserializeBoardFromDocument,
  normalizeBoard,
  serializeBoardForDocument,
} from "./storyboard_state.js";

const KEY_PREFIX = "voo.storyboard.project.v1.";
const MOVIE_PREFIX = "voo.storyboard.movie.v1.";

export function storyboardStorageKey(projectId) {
  return `${KEY_PREFIX}${projectId || "default"}`;
}

/** Identity of everything that changes the assembled picture. */
export function storyboardSignature(shots, output = null) {
  return JSON.stringify({
    output: output ? [output.aspect, output.quality] : null,
    shots: (shots ?? []).map((shot) => [
      shot.id,
      shot.assetHash ?? shot.videoAsset?.assetHash ?? shot.videoAsset?.url ?? null,
      shot.inPoint ?? 0,
      shot.outPoint ?? null,
      shot.fit ?? "cover",
      shot.transitionIn ?? "none",
      shot.transitionDuration ?? 0,
      shot.volume ?? 1,
      shot.muted === true,
      shot.fadeIn ?? 0,
      shot.fadeOut ?? 0,
      shotCaptionSignature(shot),
    ]),
  });
}

function serialisableShots(shots) {
  return (shots ?? []).map(({ videoAsset, ...shot }) => ({
    ...shot,
    videoAsset: videoAsset
      ? {
          ...videoAsset,
          url: null,
        }
      : null,
  }));
}

export function saveStoryboardProject(projectId, shots, { mode = null, modeChosen = false } = {}) {
  if (typeof globalThis.localStorage?.setItem !== "function") return;
  try {
    globalThis.localStorage.setItem(
      storyboardStorageKey(projectId),
      JSON.stringify({
        version: 1,
        savedAt: Date.now(),
        mode,
        modeChosen: modeChosen || mode != null,
        shots: serialisableShots(shots),
      }),
    );
  } catch {
    // Quota or private mode: persistence is an optimisation, not a gate.
  }
}

export function readStoryboardProject(projectId) {
  try {
    const raw = globalThis.localStorage?.getItem(storyboardStorageKey(projectId));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed?.version === 1 && Array.isArray(parsed.shots) ? parsed : null;
  } catch {
    return null;
  }
}

export async function restoreStoryboardProject(
  projectId,
  { getBlob = getImageBlob } = {},
) {
  const saved = readStoryboardProject(projectId);
  if (!saved) return null;
  const shots = [];
  for (const shot of saved.shots) {
    let videoAsset = shot.videoAsset ?? null;
    if (videoAsset?.assetId) {
      const blob = await getBlob(videoAsset.assetId).catch(() => null);
      videoAsset = blob
        ? { ...videoAsset, url: URL.createObjectURL(blob) }
        : null;
    }
    shots.push({ ...shot, videoAsset });
  }
  return shots;
}

/** Store the generated clip next to the shot and return its durable id. */
export async function persistStoryboardVideo(
  projectId,
  shotId,
  blob,
  { put = putImage } = {},
) {
  if (!(blob instanceof Blob)) return null;
  const assetId = `storyboard:${projectId || "default"}:${shotId}`;
  await put(assetId, blob);
  return assetId;
}

export async function clearStoryboardProject(
  projectId,
  shots = [],
  { remove = deleteImage } = {},
) {
  globalThis.localStorage?.removeItem(storyboardStorageKey(projectId));
  await Promise.all(
    shots
      .map((shot) => shot.videoAsset?.assetId)
      .filter(Boolean)
      .map((assetId) => remove(assetId).catch(() => {})),
  );
}

function movieStorageKey(projectId) {
  return `${MOVIE_PREFIX}${projectId || "default"}`;
}

export function readStoryboardMovie(projectId) {
  try {
    const raw = globalThis.localStorage?.getItem(movieStorageKey(projectId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** The saved render only describes the current shot order and trims. */
export function shouldRestoreMovie(meta, shots, output = null) {
  return Boolean(meta?.assetId) && meta.shotsSignature === storyboardSignature(shots, output);
}

export async function persistStoryboardMovie(
  projectId,
  blob,
  metadata = {},
  { put = putImage } = {},
) {
  if (!(blob instanceof Blob)) return null;
  const assetId = `storyboard-movie:${projectId || "default"}`;
  await put(assetId, blob);
  const record = { ...metadata, assetId, savedAt: Date.now() };
  try {
    globalThis.localStorage?.setItem(movieStorageKey(projectId), JSON.stringify(record));
  } catch {
    return null;
  }
  return record;
}

export async function restoreStoryboardMovie(
  projectId,
  { getBlob = getImageBlob } = {},
) {
  const meta = readStoryboardMovie(projectId);
  if (!meta?.assetId) return null;
  const blob = await getBlob(meta.assetId).catch(() => null);
  if (!blob) return null;
  return { ...meta, blob, url: URL.createObjectURL(blob) };
}

export async function clearStoryboardMovie(
  projectId,
  { remove = deleteImage } = {},
) {
  const meta = readStoryboardMovie(projectId);
  globalThis.localStorage?.removeItem(movieStorageKey(projectId));
  if (meta?.assetId) await remove(meta.assetId).catch(() => {});
}

// ---------------------------------------------------------------------------
// v2 board store and .voo document bridge
//
// v1 kept only a shot array in localStorage. v2 keeps the whole board (mode,
// approvals, receipts, recovery), writes it into the .voo document as well,
// and migrates a v1 row on read. Object URLs are still rebuilt on restore.
// ---------------------------------------------------------------------------
const BOARD_KEY_PREFIX = "voo.storyboard.board.v2.";

export function storyboardBoardStorageKey(projectId) {
  return `${BOARD_KEY_PREFIX}${projectId || "default"}`;
}

/** A v1 saved project row as a v2 board, with its legacy states mapped. */
export function boardFromLegacyProject(saved, { id = null, now = Date.now() } = {}) {
  if (!saved || !Array.isArray(saved.shots)) return null;
  return normalizeBoard(
    {
      id,
      mode: saved.mode ?? null,
      modeChosen: saved.modeChosen === true || saved.mode != null,
      shots: saved.shots.map((shot) => ({
        ...shot,
        videoAsset: shot.videoAsset?.assetId ? { ...shot.videoAsset, url: null } : shot.videoAsset,
      })),
      updatedAt: saved.savedAt ?? now,
    },
    { id, now },
  );
}

/** Reads the v2 board, migrating the v1 row when that is all there is. */
export function readStoryboardBoard(projectId) {
  try {
    const raw = globalThis.localStorage?.getItem(storyboardBoardStorageKey(projectId));
    if (raw) {
      const parsed = JSON.parse(raw);
      const board = deserializeBoardFromDocument(parsed?.board ?? parsed);
      if (board) return board;
    }
  } catch {
    // Fall through to the legacy row.
  }
  const legacy = readStoryboardProject(projectId);
  return legacy ? boardFromLegacyProject(legacy, { id: projectId }) : null;
}

export function saveStoryboardBoard(projectId, board) {
  if (typeof globalThis.localStorage?.setItem !== "function") return false;
  try {
    globalThis.localStorage.setItem(
      storyboardBoardStorageKey(projectId),
      JSON.stringify({
        schema: "voo.storyboard.store",
        version: 2,
        savedAt: Date.now(),
        board: serializeBoardForDocument(board),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

/** Restores a board and rebuilds the object URL of every retained clip. */
export async function restoreStoryboardBoard(
  projectId,
  { getBlob = getImageBlob } = {},
) {
  const board = readStoryboardBoard(projectId);
  if (!board) return null;
  const shots = [];
  for (const shot of board.shots) {
    let videoAsset = shot.videoAsset ?? null;
    if (videoAsset?.assetId) {
      const blob = await getBlob(videoAsset.assetId).catch(() => null);
      videoAsset = blob ? { ...videoAsset, url: URL.createObjectURL(blob) } : null;
    }
    shots.push({ ...shot, videoAsset });
  }
  return { ...board, shots };
}

export async function clearStoryboardBoard(
  projectId,
  board = null,
  { remove = deleteImage } = {},
) {
  globalThis.localStorage?.removeItem(storyboardBoardStorageKey(projectId));
  const assetIds = (board?.shots ?? [])
    .map((shot) => shot.videoAsset?.assetId)
    .filter(Boolean);
  await Promise.all(assetIds.map((assetId) => remove(assetId).catch(() => {})));
}

/** The Storyboard document section of a `.voo` envelope, or null. */
export function readBoardFromVooFile(vooFile) {
  const raw = vooFile?.document?.storyboard;
  if (!raw) return null;
  return deserializeBoardFromDocument(raw);
}

/** Returns a copy of the envelope carrying the board; assets are untouched. */
export function writeBoardToVooFile(vooFile, board) {
  if (!vooFile || typeof vooFile !== "object") return vooFile;
  return {
    ...vooFile,
    document: {
      ...(vooFile.document ?? {}),
      storyboard: serializeBoardForDocument(board),
    },
  };
}

/** Remove the Storyboard section without touching any other document data. */
export function clearBoardFromVooFile(vooFile) {
  if (!vooFile?.document || !("storyboard" in vooFile.document)) return vooFile;
  const { storyboard: _removed, ...document } = vooFile.document;
  return { ...vooFile, document };
}

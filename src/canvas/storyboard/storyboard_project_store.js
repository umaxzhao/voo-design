/**
 * Refresh-safe storyboard state: small shot metadata in localStorage, the
 * generated video blobs in the existing asset store. Object URLs are rebuilt
 * on restore because they do not survive a reload.
 */
import { deleteImage, getImageBlob, putImage } from "../store/db.js";
import { shotCaptionSignature } from "./storyboard_model.js";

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

export function saveStoryboardProject(projectId, shots) {
  if (typeof globalThis.localStorage?.setItem !== "function") return;
  try {
    globalThis.localStorage.setItem(
      storyboardStorageKey(projectId),
      JSON.stringify({
        version: 1,
        savedAt: Date.now(),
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

/**
 * Refresh-safe storyboard state: small shot metadata in localStorage, the
 * generated video blobs in the existing asset store. Object URLs are rebuilt
 * on restore because they do not survive a reload.
 */
import { deleteImage, getImageBlob, putImage } from "../store/db.js";

const KEY_PREFIX = "voo.storyboard.project.v1.";

export function storyboardStorageKey(projectId) {
  return `${KEY_PREFIX}${projectId || "default"}`;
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

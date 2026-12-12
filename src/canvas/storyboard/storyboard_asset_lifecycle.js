/** Idempotent release of storyboard object URLs. */
export function releaseShotAssetUrls(
  shots,
  released = new Set(),
  revoke = (url) => URL.revokeObjectURL(url),
) {
  for (const shot of shots ?? []) {
    const url = shot?.videoAsset?.url;
    if (!url?.startsWith("blob:") || released.has(url)) continue;
    released.add(url);
    revoke(url);
  }
  return released;
}

/** Idempotent release of the final movie and its SRT sidecar. */
export function releaseMovieUrls(
  movie,
  released = new Set(),
  revoke = (url) => URL.revokeObjectURL(url),
) {
  for (const url of [movie?.url, movie?.srtUrl]) {
    if (!url?.startsWith("blob:") || released.has(url)) continue;
    released.add(url);
    revoke(url);
  }
  return released;
}

/**
 * Storyboard audio mix: per-shot volume, mute and fades, transition
 * cross-fades, and a master limiter. Shared by the browser export path and
 * unit/e2e harnesses.
 */

export function audioMixKey(entries) {
  return JSON.stringify(
    (entries ?? []).map((entry) => [
      entry.shot?.id,
      entry.shot?.videoAsset?.url,
      Math.round(entry.start * 1000),
      Math.round((entry.sourceStart ?? 0) * 1000),
      Math.round(entry.duration * 1000),
      Math.round((entry.fadeIn ?? 0) * 1000),
      Math.round((entry.fadeOut ?? 0) * 1000),
      entry.shot?.volume ?? 1,
      entry.shot?.muted === true,
      Math.round((entry.shot?.fadeIn ?? 0) * 1000),
      Math.round((entry.shot?.fadeOut ?? 0) * 1000),
    ]),
  );
}

/**
 * @param {object} options
 * @param {Array<{shot: object, start: number, sourceStart?: number, duration: number, fadeIn?: number, fadeOut?: number}>} options.entries
 * @param {(context: AudioContext, source: string) => Promise<AudioBuffer|null>} options.decode
 * @param {(channels: number, length: number, sampleRate: number) => BaseAudioContext} [options.createContext]
 */
export async function renderStoryboardAudio({
  entries,
  decode,
  createContext = (channels, length, sampleRate) =>
    new OfflineAudioContext(channels, length, sampleRate),
  sampleRate = 48_000,
}) {
  const key = audioMixKey(entries);
  if (!entries?.length) return { buffer: null, key, scheduled: 0 };
  const total = Math.max(...entries.map((entry) => entry.start + entry.duration));
  const context = createContext(2, Math.max(1, Math.ceil(total * sampleRate)), sampleRate);
  const limiter = context.createDynamicsCompressor?.() ?? null;
  if (limiter) {
    limiter.threshold.value = -1;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.1;
    limiter.connect(context.destination);
  }
  const destination = limiter ?? context.destination;
  const buffers = new Map();
  let scheduled = 0;
  for (const entry of entries) {
    const shot = entry.shot;
    const volume = Math.min(1, Math.max(0, shot?.volume ?? 1));
    if (!shot || shot.muted || volume <= 0) continue;
    const source = shot.videoAsset?.url;
    if (!source) continue;
    if (!buffers.has(source)) {
      buffers.set(source, (await decode?.(context, source).catch(() => null)) ?? null);
    }
    const buffer = buffers.get(source);
    if (!buffer) continue;
    const offset = (shot.inPoint ?? 0) + (entry.sourceStart ?? 0);
    const duration = Math.min(entry.duration, Math.max(0, buffer.duration - offset));
    if (!(duration > 0)) continue;
    const clip = context.createBufferSource();
    clip.buffer = buffer;
    const userGain = context.createGain();
    const transitionGain = context.createGain();
    const userFadeIn = Math.min(shot.fadeIn ?? 0, duration);
    const userFadeOut = Math.min(shot.fadeOut ?? 0, duration);
    userGain.gain.setValueAtTime(userFadeIn > 0 ? 0 : volume, entry.start);
    if (userFadeIn > 0) userGain.gain.linearRampToValueAtTime(volume, entry.start + userFadeIn);
    if (userFadeOut > 0) {
      userGain.gain.setValueAtTime(volume, entry.start + duration - userFadeOut);
      userGain.gain.linearRampToValueAtTime(0, entry.start + duration);
    }
    const fadeIn = Math.min(entry.fadeIn ?? 0, duration);
    const fadeOut = Math.min(entry.fadeOut ?? 0, duration);
    transitionGain.gain.setValueAtTime(fadeIn > 0 ? 0 : 1, entry.start);
    if (fadeIn > 0) transitionGain.gain.linearRampToValueAtTime(1, entry.start + fadeIn);
    if (fadeOut > 0) {
      transitionGain.gain.setValueAtTime(1, entry.start + duration - fadeOut);
      transitionGain.gain.linearRampToValueAtTime(0, entry.start + duration);
    }
    clip.connect(userGain);
    userGain.connect(transitionGain);
    transitionGain.connect(destination);
    clip.start(entry.start, offset, duration);
    scheduled += 1;
  }
  if (!scheduled) return { buffer: null, key, scheduled: 0 };
  return { buffer: await context.startRendering(), key, scheduled };
}

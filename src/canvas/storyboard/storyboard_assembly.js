/**
 * Multi-shot assembly: encode each approved shot independently, keep only the
 * contiguous successful prefix, then mux the ordered frames (and optional
 * mixed audio) into one MP4 with a single resolution, frame rate and clock.
 */
import {
  encodeExportAudio,
  pickAvcCodec,
  sceneVideoBitrate,
} from "../editor/scene-video-export.js";
import { shotCaptionSignature, shotPlayableDuration } from "./storyboard_model.js";

export const STORYBOARD_ASSEMBLY_FAILED = "STORYBOARD_ASSEMBLY_FAILED";

/** Frame ranges for each shot on one shared timeline. */
export function planStoryboardFrames(shots, fps = 30) {
  const rate = Math.max(1, Number(fps) || 30);
  let startFrame = 0;
  return (shots ?? []).map((shot, index) => {
    const duration = Math.max(1 / rate, shotPlayableDuration(shot));
    const frameCount = Math.max(1, Math.round(duration * rate));
    const item = { shot, index, startFrame, frameCount, duration: frameCount / rate };
    startFrame += frameCount;
    return item;
  });
}

/**
 * Ordered render segments after transitions: solid shot bodies plus dissolve
 * ranges that overlap the outgoing tail and incoming head exactly once.
 */
export function planStoryboardSegments(shots, fps = 30) {
  const rate = Math.max(1, Number(fps) || 30);
  const list = shots ?? [];
  const durations = list.map((shot) =>
    Math.max(1, Math.round(shotPlayableDuration(shot) * rate)),
  );
  const transitions = list.map((shot, index) => {
    if (index === 0 || shot?.transitionIn !== "dissolve") return 0;
    const wanted = Math.round((Number(shot.transitionDuration) || 0) * rate);
    return Math.max(0, Math.min(wanted, Math.floor(Math.min(durations[index - 1], durations[index]) / 2)));
  });
  const starts = [0];
  for (let index = 1; index < list.length; index += 1) {
    starts[index] = starts[index - 1] + durations[index - 1] - transitions[index];
  }
  const totalFrames = list.length ? starts.at(-1) + durations.at(-1) : 0;
  const segments = [];
  for (let index = 0; index < list.length; index += 1) {
    const head = index > 0 ? transitions[index] : 0;
    const tail = index < list.length - 1 ? transitions[index + 1] : 0;
    const bodyFrames = durations[index] - head - tail;
    if (bodyFrames > 0) {
      segments.push({
        kind: "shot",
        shotIndex: index,
        startFrame: starts[index] + head,
        frameCount: bodyFrames,
        sourceOffset: head,
      });
    }
    if (index < list.length - 1 && transitions[index + 1] > 0) {
      segments.push({
        kind: "dissolve",
        fromIndex: index,
        toIndex: index + 1,
        startFrame: starts[index + 1],
        frameCount: transitions[index + 1],
        fromOffset: durations[index] - transitions[index + 1],
        toOffset: 0,
      });
    }
  }
  return {
    rate,
    shots: list,
    durations,
    transitions,
    starts,
    totalFrames,
    totalDuration: totalFrames / rate,
    segments,
  };
}

/** Per-layer audio spans matching the encoded picture segments. */
export function storyboardAudioTimeline(segments, shots, rate = 30) {
  const fps = Math.max(1, Number(rate) || 30);
  const entries = [];
  for (const item of segments ?? []) {
    const start = item.startFrame / fps;
    const duration = item.frameCount / fps;
    if (item.kind === "dissolve") {
      entries.push({ shot: shots[item.fromIndex], start, sourceStart: item.fromOffset / fps, duration, fadeIn: 0, fadeOut: duration });
      entries.push({ shot: shots[item.toIndex], start, sourceStart: item.toOffset / fps, duration, fadeIn: duration, fadeOut: 0 });
    } else {
      entries.push({ shot: shots[item.shotIndex], start, sourceStart: item.sourceOffset / fps, duration, fadeIn: 0, fadeOut: 0 });
    }
  }
  return entries;
}

function waitForQueue(encoder) {
  return new Promise((resolve) => {
    const wait = () =>
      encoder.encodeQueueSize <= 4 ? resolve() : setTimeout(wait, 4);
    wait();
  });
}

/** Let input and canvas work run between encoded frames. */
async function yieldToMain() {
  if (typeof globalThis.scheduler?.yield === "function") {
    await globalThis.scheduler.yield();
  } else {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** Explicit pause point: the caller can freeze between frames and resume. */
async function waitWhilePaused(isPaused, signal) {
  if (typeof isPaused !== "function") return;
  while (isPaused()) {
    signal?.throwIfAborted();
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** A hidden tab pauses the export instead of competing for GPU/main-thread time. */
async function waitUntilVisible(signal) {
  if (typeof document === "undefined" || !document.hidden) return;
  await new Promise((resolve, reject) => {
    const cleanup = () => {
      document.removeEventListener("visibilitychange", onVisible);
      signal?.removeEventListener("abort", onAbort);
    };
    const onVisible = () => {
      if (document.hidden) return;
      cleanup();
      resolve();
    };
    const onAbort = () => {
      cleanup();
      reject(signal?.reason ?? new Error("Aborted"));
    };
    document.addEventListener("visibilitychange", onVisible);
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) onAbort();
  });
}

/**
 * @param {object} options
 * @param {Array<object>} options.shots      approved shots in display order
 * @param {number} options.width / height    one output resolution for all shots
 * @param {number} options.fps              one output frame rate for all shots
 * @param {(ctx, shot, localFrame, globalFrame) => void|Promise<void>} options.drawFrame
 * @param {(completedShots) => Promise<AudioBuffer|null>} [options.renderAudio]
 * @param {number} [options.retries]         per-frame retries before a shot fails
 */
export async function assembleStoryboardMp4({
  shots,
  width,
  height,
  fps = 30,
  quality = null,
  videoCodec = "avc",
  audioCodec = "aac",
  isPaused = null,
  drawFrame,
  renderAudio = null,
  retries = 2,
  encodedCache = null,
  onProgress,
  signal,
}) {
  if (!Array.isArray(shots) || shots.length === 0) {
    throw Object.assign(new Error("STORYBOARD_EMPTY"), { code: "STORYBOARD_EMPTY" });
  }
  if (typeof drawFrame !== "function") {
    throw Object.assign(new Error("STORYBOARD_DRAW_FRAME_REQUIRED"), {
      code: "STORYBOARD_DRAW_FRAME_REQUIRED",
    });
  }
  const hasVisual = shots.some(
    (shot) =>
      shot?.videoAsset?.url ||
      shot?.thumbnail ||
      shot?.animation ||
      (Array.isArray(shot?.animationTracks) && shot.animationTracks.length > 0),
  );
  if (!hasVisual) {
    throw Object.assign(new Error("STORYBOARD_NO_VISUAL"), {
      code: "STORYBOARD_NO_VISUAL",
    });
  }
  if (typeof document === "undefined" || typeof VideoEncoder !== "function" || typeof VideoFrame !== "function") {
    throw Object.assign(new Error("STORYBOARD_ASSEMBLY_UNSUPPORTED"), {
      code: "STORYBOARD_ASSEMBLY_UNSUPPORTED",
    });
  }
  signal?.throwIfAborted();
  const outWidth = Math.max(2, Math.round(width) + (Math.round(width) % 2));
  const outHeight = Math.max(2, Math.round(height) + (Math.round(height) % 2));
  const rate = Math.max(1, Number(fps) || 30);
  const plan = planStoryboardSegments(shots, rate);
  const totalFrames = plan.totalFrames;
  const bitrate = sceneVideoBitrate(outWidth, outHeight, rate, quality);
  let codec;
  if (videoCodec === "vp9") {
    const support = await VideoEncoder.isConfigSupported({
      codec: "vp09.00.10.08",
      width: outWidth,
      height: outHeight,
      bitrate,
      framerate: rate,
    }).catch(() => null);
    if (!support?.supported) {
      throw Object.assign(new Error("STORYBOARD_ASSEMBLY_UNSUPPORTED"), {
        code: "STORYBOARD_ASSEMBLY_UNSUPPORTED",
      });
    }
    codec = "vp09.00.10.08";
  } else {
    codec = await pickAvcCodec({
      width: outWidth,
      height: outHeight,
      bitrate,
      framerate: rate,
    });
  }
  if (!codec) {
    throw Object.assign(new Error("STORYBOARD_ASSEMBLY_UNSUPPORTED"), {
      code: "STORYBOARD_ASSEMBLY_UNSUPPORTED",
    });
  }
  const canvas = document.createElement("canvas");
  canvas.width = outWidth;
  canvas.height = outHeight;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) {
    throw Object.assign(new Error("STORYBOARD_ASSEMBLY_UNSUPPORTED"), {
      code: "STORYBOARD_ASSEMBLY_UNSUPPORTED",
    });
  }
  const offscreen = document.createElement("canvas");
  offscreen.width = outWidth;
  offscreen.height = outHeight;
  const offContext = offscreen.getContext("2d", { alpha: false });

  const encodedShots = [];
  let failed = null;
  let doneFrames = 0;
  let reused = 0;
  const startedAt = Date.now();
  const report = (item, frameInShot = 0, encoder = null) => {
    const fraction = Math.min(1, (doneFrames + frameInShot) / totalFrames);
    const elapsedMs = Date.now() - startedAt;
    onProgress?.(fraction, {
      fraction,
      shotIndex: (item?.kind === "dissolve" ? item.toIndex : item?.shotIndex ?? 0) + 1,
      shotCount: shots.length,
      shotId:
        item?.kind === "dissolve"
          ? `${shots[item.fromIndex]?.id}->${shots[item.toIndex]?.id}`
          : shots[item?.shotIndex]?.id ?? null,
      frame: doneFrames + frameInShot,
      totalFrames,
      encodeQueueSize: encoder?.encodeQueueSize ?? null,
      elapsedMs,
      etaMs: fraction > 0 ? Math.round((elapsedMs * (1 - fraction)) / fraction) : null,
    });
  };
  const shotKey = (shot) =>
    `${shot.id}:${shot.assetHash ?? shot.videoAsset?.assetHash ?? shot.videoAsset?.url ?? shot.duration}:${shot.inPoint ?? 0}:${shot.outPoint ?? "end"}:${shot.fit ?? "cover"}:${shotCaptionSignature(shot)}`;
  const cacheKey = (item) => {
    const preset = `${outWidth}x${outHeight}@${rate}`;
    if (item.kind === "dissolve") {
      return `${preset}:dissolve:${shotKey(shots[item.fromIndex])}:${item.fromOffset}:${item.frameCount}:${shotKey(shots[item.toIndex])}:${item.toOffset}`;
    }
    return `${preset}:body:${shotKey(shots[item.shotIndex])}:${item.sourceOffset}:${item.frameCount}`;
  };
  if (encodedCache instanceof Map) {
    const live = new Set(plan.segments.map((item) => cacheKey(item)));
    for (const key of encodedCache.keys()) {
      if (!live.has(key)) encodedCache.delete(key);
    }
  }
  for (const item of plan.segments) {
    signal?.throwIfAborted();
    const cached = await encodedCache?.get?.(cacheKey(item));
    if (cached) {
      encodedShots.push({ ...item, chunks: cached });
      doneFrames += item.frameCount;
      reused += 1;
      report(item);
      continue;
    }
    const chunks = [];
    let encoderError = null;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => chunks.push({ chunk, meta }),
      error: (error) => { encoderError = error; },
    });
    encoder.configure({
      codec,
      width: outWidth,
      height: outHeight,
      bitrate,
      framerate: rate,
      latencyMode: "quality",
    });
    let ok = true;
    for (let local = 0; local < item.frameCount; local += 1) {
      signal?.throwIfAborted();
      await waitWhilePaused(isPaused, signal);
      await waitUntilVisible(signal);
      let attempt = 0;
      while (true) {
        try {
          context.fillStyle = "#000000";
          context.fillRect(0, 0, outWidth, outHeight);
          const info = { width: outWidth, height: outHeight, fps: rate };
          if (item.kind === "dissolve") {
            await drawFrame(context, shots[item.fromIndex], item.fromOffset + local, item.startFrame + local, info);
            offContext.fillStyle = "#000000";
            offContext.fillRect(0, 0, outWidth, outHeight);
            await drawFrame(offContext, shots[item.toIndex], item.toOffset + local, item.startFrame + local, info);
            context.globalAlpha = Math.min(1, Math.max(0, (local + 0.5) / item.frameCount));
            context.drawImage(offscreen, 0, 0);
            context.globalAlpha = 1;
          } else {
            await drawFrame(context, shots[item.shotIndex], item.sourceOffset + local, item.startFrame + local, info);
          }
          break;
        } catch (error) {
          attempt += 1;
          if (attempt > retries) {
            ok = false;
            failed = { ...item, error };
            break;
          }
        }
      }
      if (!ok) break;
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((local / rate) * 1e6),
        duration: Math.round(1e6 / rate),
      });
      encoder.encode(frame, { keyFrame: local === 0 });
      frame.close();
      if (encoder.encodeQueueSize > 8) await waitForQueue(encoder);
      if (local % 4 === 3) await yieldToMain();
      if (local % 2 === 0 || local === item.frameCount - 1) {
        report(item, local + 1, encoder);
      }
      if (encoderError) {
        ok = false;
        failed = { ...item, error: encoderError };
        break;
      }
    }
    if (ok) {
      try {
        await encoder.flush();
      } catch (error) {
        ok = false;
        failed = { ...item, error };
      }
    }
    encoder.close();
    if (!ok) break;
    encodedShots.push({ ...item, chunks });
    await encodedCache?.set?.(cacheKey(item), chunks);
    doneFrames += item.frameCount;
    report(item);
  }

  if (!encodedShots.length) {
    throw Object.assign(new Error(STORYBOARD_ASSEMBLY_FAILED), {
      code: STORYBOARD_ASSEMBLY_FAILED,
      failedShot: failed?.shot ?? null,
      failedIndex: failed?.index ?? null,
      cause: failed?.error,
    });
  }

  const completedShots = [];
  const seen = new Set();
  for (const item of encodedShots) {
    const indexes = item.kind === "dissolve" ? [item.fromIndex, item.toIndex] : [item.shotIndex];
    for (const index of indexes) {
      const shot = shots[index];
      if (shot && !seen.has(shot.id)) {
        seen.add(shot.id);
        completedShots.push(shot);
      }
    }
  }
  let audioBuffer = null;
  let audioError = null;
  if (typeof renderAudio === "function") {
    try {
      audioBuffer = await renderAudio(
        storyboardAudioTimeline(encodedShots, shots, rate),
        completedShots,
      );
    } catch (error) {
      // A failed mix must not discard the reviewed picture.
      audioError = error;
    }
  }
  const { Muxer, ArrayBufferTarget } = await import("mp4-muxer");
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: videoCodec === "vp9" ? "vp9" : "avc", width: outWidth, height: outHeight },
    ...(audioBuffer
      ? {
          audio: {
            codec: audioCodec === "opus" ? "opus" : "aac",
            sampleRate: audioBuffer.sampleRate,
            numberOfChannels: Math.min(2, audioBuffer.numberOfChannels),
          },
        }
      : {}),
    fastStart: "in-memory",
  });
  for (const item of encodedShots) {
    const offset = Math.round((item.startFrame / rate) * 1e6);
    for (const { chunk, meta } of item.chunks) {
      // Cached chunks carry shot-local timestamps so they survive reordering;
      // shift them onto the assembled timeline at mux time.
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      muxer.addVideoChunk(
        new EncodedVideoChunk({
          type: chunk.type,
          timestamp: chunk.timestamp + offset,
          duration: chunk.duration,
          data,
        }),
        meta,
      );
    }
  }
  if (audioBuffer) {
    const encoded = await encodeExportAudio(audioBuffer, muxer, audioCodec);
    if (!encoded) {
      throw Object.assign(new Error("STORYBOARD_AUDIO_ENCODE_FAILED"), {
        code: "STORYBOARD_AUDIO_ENCODE_FAILED",
        completedShots,
      });
    }
  }
  muxer.finalize();
  const failedIndex = failed
    ? failed.kind === "dissolve"
      ? failed.toIndex
      : failed.shotIndex
    : null;
  return {
    blob: new Blob([target.buffer], { type: "video/mp4" }),
    completedShots,
    failedShot: failedIndex === null ? null : shots[failedIndex],
    failedIndex,
    failedError: failed?.error ?? null,
    audioError,
    reusedShots: reused,
    duration: encodedShots.reduce((sum, item) => sum + item.frameCount, 0) / rate,
    frames: encodedShots.reduce((sum, item) => sum + item.frameCount, 0),
    width: outWidth,
    height: outHeight,
    fps: rate,
    videoCodec,
  };
}

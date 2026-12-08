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
import { shotPlayableDuration } from "./storyboard_model.js";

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

function waitForQueue(encoder) {
  return new Promise((resolve) => {
    const wait = () =>
      encoder.encodeQueueSize <= 4 ? resolve() : setTimeout(wait, 4);
    wait();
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
  if (typeof document === "undefined" || typeof VideoEncoder !== "function" || typeof VideoFrame !== "function") {
    throw Object.assign(new Error("STORYBOARD_ASSEMBLY_UNSUPPORTED"), {
      code: "STORYBOARD_ASSEMBLY_UNSUPPORTED",
    });
  }
  signal?.throwIfAborted();
  const outWidth = Math.max(2, Math.round(width) + (Math.round(width) % 2));
  const outHeight = Math.max(2, Math.round(height) + (Math.round(height) % 2));
  const rate = Math.max(1, Number(fps) || 30);
  const plan = planStoryboardFrames(shots, rate);
  const totalFrames = plan.reduce((sum, item) => sum + item.frameCount, 0);
  const bitrate = sceneVideoBitrate(outWidth, outHeight, rate);
  const codec = await pickAvcCodec({
    width: outWidth,
    height: outHeight,
    bitrate,
    framerate: rate,
  });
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

  const encodedShots = [];
  let failed = null;
  let doneFrames = 0;
  let reused = 0;
  const startedAt = Date.now();
  const report = (item, frameInShot = 0) => {
    const fraction = Math.min(1, (doneFrames + frameInShot) / totalFrames);
    const elapsedMs = Date.now() - startedAt;
    onProgress?.(fraction, {
      fraction,
      shotIndex: (item?.index ?? 0) + 1,
      shotCount: plan.length,
      shotId: item?.shot?.id ?? null,
      frame: doneFrames + frameInShot,
      totalFrames,
      elapsedMs,
      etaMs: fraction > 0 ? Math.round((elapsedMs * (1 - fraction)) / fraction) : null,
    });
  };
  const cacheKey = (shot) =>
    `${outWidth}x${outHeight}@${rate}:${shot.id}:${shot.assetHash ?? shot.videoAsset?.assetHash ?? shot.videoAsset?.url ?? shot.duration}:${shot.inPoint ?? 0}:${shot.outPoint ?? "end"}`;
  if (encodedCache) {
    const live = new Set(plan.map((item) => cacheKey(item.shot)));
    for (const key of encodedCache.keys()) {
      if (!live.has(key)) encodedCache.delete(key);
    }
  }
  for (const item of plan) {
    signal?.throwIfAborted();
    const cached = encodedCache?.get(cacheKey(item.shot));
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
      let attempt = 0;
      while (true) {
        try {
          context.fillStyle = "#000000";
          context.fillRect(0, 0, outWidth, outHeight);
          await drawFrame(context, item.shot, local, item.startFrame + local, {
            width: outWidth,
            height: outHeight,
            fps: rate,
          });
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
      if (local % 2 === 0 || local === item.frameCount - 1) {
        report(item, local + 1);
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
    encodedCache?.set(cacheKey(item.shot), chunks);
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

  const completedShots = encodedShots.map((item) => item.shot);
  let audioBuffer = null;
  let audioError = null;
  if (typeof renderAudio === "function") {
    try {
      audioBuffer = await renderAudio(completedShots);
    } catch (error) {
      // A failed mix must not discard the reviewed picture.
      audioError = error;
    }
  }
  const { Muxer, ArrayBufferTarget } = await import("mp4-muxer");
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width: outWidth, height: outHeight },
    ...(audioBuffer
      ? {
          audio: {
            codec: "aac",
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
    const encoded = await encodeExportAudio(audioBuffer, muxer);
    if (!encoded) {
      throw Object.assign(new Error("STORYBOARD_AUDIO_ENCODE_FAILED"), {
        code: "STORYBOARD_AUDIO_ENCODE_FAILED",
        completedShots,
      });
    }
  }
  muxer.finalize();
  return {
    blob: new Blob([target.buffer], { type: "video/mp4" }),
    completedShots,
    failedShot: failed?.shot ?? null,
    failedIndex: failed?.index ?? null,
    failedError: failed?.error ?? null,
    audioError,
    reusedShots: reused,
    duration: completedShots.reduce((sum, shot) => sum + shotPlayableDuration(shot), 0),
    frames: encodedShots.reduce((sum, item) => sum + item.frameCount, 0),
    width: outWidth,
    height: outHeight,
    fps: rate,
  };
}

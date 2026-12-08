import { getMotionTimeline } from "./scene-motion.js";

/** Video/audio layers whose own sound should join the recorded export. */
export function collectAudibleLayers(doc) {
  return (doc?.nodes ?? []).filter(
    (node) =>
      node.visible !== false &&
      (node.kind === "video" || node.kind === "audio") &&
      typeof node.src === "string" &&
      !node.media?.muted &&
      (node.media?.volume ?? 1) > 0,
  );
}

function mediaReady(element, signal) {
  return new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      element.removeEventListener("loadeddata", loaded);
      element.removeEventListener("error", failed);
      signal?.removeEventListener("abort", aborted);
    };
    const loaded = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(new Error("AUDIO_LOAD_FAILED")); };
    const aborted = () => { cleanup(); reject(signal.reason); };
    element.addEventListener("loadeddata", loaded, { once: true });
    element.addEventListener("error", failed, { once: true });
    signal?.addEventListener("abort", aborted, { once: true });
    timer = setTimeout(failed, 10000);
    element.load();
    if (signal?.aborted) aborted();
  });
}

/**
 * Mix a document's video/audio layers into one Web Audio stream so the
 * MediaRecorder export keeps sound. Returns null when nothing is audible or
 * the platform has no AudioContext.
 */
async function createExportAudio(doc, signal) {
  const layers = collectAudibleLayers(doc);
  if (!layers.length || typeof document === "undefined") return null;
  const AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!AudioContextClass) return null;
  const context = new AudioContextClass();
  const destination = context.createMediaStreamDestination();
  const entries = [];
  const dispose = async () => {
    for (const { element, source, gain } of entries) {
      element.pause();
      element.removeAttribute("src");
      element.load();
      source.disconnect();
      gain.disconnect();
    }
    destination.stream.getTracks().forEach((track) => track.stop());
    if (context.state !== "closed") await context.close();
  };
  try {
    await context.resume();
    for (const layer of layers) {
      signal?.throwIfAborted();
      const element = document.createElement(layer.kind === "audio" ? "audio" : "video");
      if (layer.kind !== "audio") element.crossOrigin = "anonymous";
      element.preload = "auto";
      element.playsInline = true;
      element.loop = layer.media?.loop !== false;
      element.src = layer.src;
      const source = context.createMediaElementSource(element);
      const gain = context.createGain();
      gain.gain.value = layer.media?.volume ?? 1;
      source.connect(gain);
      gain.connect(destination);
      entries.push({ element, source, gain, layer, active: false });
      await mediaReady(element, signal);
    }
    return {
      tracks: destination.stream.getAudioTracks(),
      async sync(time) {
        for (const entry of entries) {
          const { element, layer } = entry;
          const start = layer.timing?.start ?? 0;
          const sourceTime =
            (layer.media?.inPoint ?? 0) +
            Math.max(0, time - start) * (layer.media?.speed ?? 1);
          const end = Math.min(layer.media?.outPoint ?? Infinity, element.duration || Infinity);
          const active = time >= start && time < (layer.timing?.end ?? Infinity) && sourceTime < end;
          if (active) {
            if (!entry.active || Math.abs(element.currentTime - sourceTime) > 0.2) {
              element.currentTime = sourceTime;
            }
            if (!entry.active) await element.play().catch(() => {});
          } else if (entry.active) {
            element.pause();
          }
          entry.active = active;
        }
      },
      dispose,
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}

const MIME_TYPES = {
  webm: ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"],
  mp4: ["video/mp4"],
};

export function sceneVideoMimeType(format) {
  if (!globalThis.HTMLCanvasElement?.prototype.captureStream) return null;
  return MIME_TYPES[format]?.find((type) => globalThis.MediaRecorder?.isTypeSupported?.(type)) ?? null;
}

/**
 * MediaRecorder defaults to a low bitrate, which visibly mushes gradients and
 * type at export size. Scale with pixels per second, bounded so 4K stays sane
 * and small canvases do not waste bytes.
 */
export function sceneVideoBitrate(width, height, fps) {
  const pixels = Math.max(1, width) * Math.max(1, height);
  const rate = Math.max(1, fps);
  return Math.round(Math.min(40_000_000, Math.max(4_000_000, pixels * rate * 0.12)));
}

function nextFrame(signal) {
  return new Promise((resolve, reject) => {
    const frame = requestAnimationFrame((time) => {
      signal?.removeEventListener("abort", abort);
      resolve(time);
    });
    function abort() {
      cancelAnimationFrame(frame);
      reject(signal.reason);
    }
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
}

/** Adapted from Voo Create's canvas/MediaRecorder exporter, using explicit frame times. */
export async function exportSceneVideo(engine, { format, resolveCanvas, onProgress, signal, scale = 1 }) {
  const mimeType = sceneVideoMimeType(format);
  if (!mimeType) throw new Error("EXPORT_FORMAT_UNSUPPORTED");
  signal?.throwIfAborted();
  const doc = engine.getDocument();
  const { duration, fps } = getMotionTimeline(doc);
  const frameRate = Math.min(60, fps);
  const renderFrame = (time) => engine.exportPngCanvas(scale, resolveCanvas, { time, transparent: false });
  const initial = renderFrame(0);
  if (!initial) throw new Error("EXPORT_TOO_LARGE");

  const canvas = document.createElement("canvas");
  // Common MP4 encoders require even dimensions. Add at most one background
  // pixel per axis instead of resampling the artwork.
  canvas.width = initial.width + (format === "mp4" ? initial.width % 2 : 0);
  canvas.height = initial.height + (format === "mp4" ? initial.height % 2 : 0);
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("EXPORT_TOO_LARGE");
  const paint = (frame) => {
    context.fillStyle = "#000000";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(frame, 0, 0);
  };
  // Sound is optional: a document with no audible media, or a browser without
  // Web Audio, still exports the silent picture rather than failing.
  const audio = await createExportAudio(doc, signal).catch(() => null);
  paint(initial);
  const stream = canvas.captureStream(frameRate);
  for (const track of audio?.tracks ?? []) stream.addTrack(track);
  let recorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: sceneVideoBitrate(canvas.width, canvas.height, frameRate),
      ...(audio ? { audioBitsPerSecond: 192_000 } : {}),
    });
    const chunks = [];
    let recorderError;
    const completed = new Promise((resolve, reject) => {
      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size) chunks.push(event.data);
      });
      recorder.addEventListener("error", (event) => {
        recorderError = event.error ?? new Error("EXPORT_VIDEO_FAILED");
        reject(recorderError);
      }, { once: true });
      recorder.addEventListener("stop", () => resolve(
        new Blob(chunks, { type: format === "mp4" ? "video/mp4" : "video/webm" }),
      ), { once: true });
    });
    // The error event can arrive between animation frames.
    completed.catch(() => {});
    recorder.start();
    const start = performance.now();
    let lastFrame = 0;
    onProgress?.(0);
    while (true) {
      const now = await nextFrame(signal);
      if (recorderError) throw recorderError;
      if (document.hidden) throw new Error("EXPORT_VIDEO_BACKGROUND");
      if (engine.getDocument() !== doc) throw new Error("EXPORT_VIDEO_CHANGED");
      if (recorder.state !== "recording") throw new Error("EXPORT_VIDEO_FAILED");
      const elapsed = (now - start) / 1000;
      if (elapsed >= duration) break;
      await audio?.sync(elapsed);
      const frame = Math.floor(elapsed * frameRate);
      if (frame <= lastFrame) continue;
      paint(renderFrame(frame / frameRate));
      lastFrame = frame;
      onProgress?.(elapsed / duration);
    }
    recorder.stop();
    const blob = await completed;
    signal?.throwIfAborted();
    if (!blob.size) throw new Error("EXPORT_VIDEO_FAILED");
    onProgress?.(1);
    return blob;
  } finally {
    if (recorder && recorder.state !== "inactive") recorder.stop();
    stream.getTracks().forEach((track) => track.stop());
    await audio?.dispose();
  }
}

import { getMotionTimeline } from "./scene-motion.js";

const MIME_TYPES = {
  webm: ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"],
  mp4: ["video/mp4"],
};

export function sceneVideoMimeType(format) {
  if (!globalThis.HTMLCanvasElement?.prototype.captureStream) return null;
  return MIME_TYPES[format]?.find((type) => globalThis.MediaRecorder?.isTypeSupported?.(type)) ?? null;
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
export async function exportSceneVideo(engine, { format, resolveCanvas, onProgress, signal }) {
  const mimeType = sceneVideoMimeType(format);
  if (!mimeType) throw new Error("EXPORT_FORMAT_UNSUPPORTED");
  signal?.throwIfAborted();
  const doc = engine.getDocument();
  const { duration, fps } = getMotionTimeline(doc);
  const frameRate = Math.min(60, fps);
  const renderFrame = (time) => engine.exportPngCanvas(1, resolveCanvas, { time, transparent: false });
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
  paint(initial);
  const stream = canvas.captureStream(frameRate);
  let recorder;
  try {
    recorder = new MediaRecorder(stream, { mimeType });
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
  }
}

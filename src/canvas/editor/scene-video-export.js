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

/**
 * Length of an audio layer's contribution: its explicit end, or the document
 * duration when the clip is open-ended.
 */
export function audioLayerSpan(layer, duration) {
  const start = layer?.timing?.start ?? 0;
  const end = layer?.timing?.end ?? duration;
  return Math.max(0.001, end - start);
}

/** Linear fade-in/out envelope at `local` seconds inside a `span`-second clip. */
export function mediaEnvelopeAt(local, span, fadeIn = 0, fadeOut = 0) {
  const time = Math.max(0, Number(local) || 0);
  const length = Math.max(0.001, Number(span) || 0);
  const inn = Math.max(0, Number(fadeIn) || 0);
  const out = Math.max(0, Number(fadeOut) || 0);
  return Math.max(
    0,
    Math.min(
      inn > 0 ? Math.min(1, time / inn) : 1,
      out > 0 ? Math.min(1, (length - time) / out) : 1,
    ),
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
async function createExportAudio(doc, signal, { audioTrackIndex = 0 } = {}) {
  // Only the first track is reachable through a media element.
  if (audioTrackIndex > 0) {
    throw Object.assign(new Error("AUDIO_TRACK_SELECTION_NEEDS_WEBCODECS"), {
      code: "AUDIO_TRACK_SELECTION_NEEDS_WEBCODECS",
    });
  }
  const layers = collectAudibleLayers(doc);
  if (!layers.length || typeof document === "undefined") return null;
  const { duration } = getMotionTimeline(doc);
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
          const local = Math.max(0, time - start);
          const span = audioLayerSpan(layer, duration);
          const envelope = mediaEnvelopeAt(
            local,
            span,
            layer.media?.fadeIn,
            layer.media?.fadeOut,
          );
          entry.gain.gain.value =
            Math.min(1, Math.max(0, layer.media?.volume ?? 1)) * envelope;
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

/** The export button may start when either the recorder or WebCodecs can encode. */
export function sceneVideoFormatSupported(format) {
  if (sceneVideoMimeType(format)) return true;
  return format === "mp4" && typeof globalThis.VideoEncoder === "function";
}

/**
 * MediaRecorder defaults to a low bitrate, which visibly mushes gradients and
 * type at export size. Scale with pixels per second, bounded so 4K stays sane
 * and small canvases do not waste bytes.
 */
/**
 * The MediaRecorder fallback records media elements, which expose only the
 * first audio track. Track selection is a WebCodecs-path feature.
 */
export function resolveAudioTrackIndex({ deterministic, requested = 0 }) {
  if (!deterministic) return 0;
  const value = Math.floor(Number(requested));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function qualityBitrateMultiplier(quality) {
  if (quality == null || !Number.isFinite(Number(quality))) return 1;
  const q = Math.min(1, Math.max(0, Number(quality)));
  if (q <= 0.6) return 0.5;
  if (q <= 0.85) return 1;
  return 1.5;
}

export function sceneVideoBitrate(width, height, fps, quality = null) {
  const pixels = Math.max(1, width) * Math.max(1, height);
  const rate = Math.max(1, fps);
  const base = Math.min(40_000_000, Math.max(4_000_000, pixels * rate * 0.12));
  if (quality == null) return Math.round(base);
  return Math.round(
    Math.min(60_000_000, Math.max(2_000_000, base * qualityBitrateMultiplier(quality))),
  );
}

/** WebCodecs gives frame-exact MP4 output; audio is muxed when it can be decoded offline. */
export function deterministicExportEligible(doc, format) {
  return format === "mp4" && Array.isArray(doc?.nodes);
}

const AVC_CODECS = Object.freeze(["avc1.42001f", "avc1.4d4028", "avc1.640033"]);

/** Let input, resize and AI work run between heavy export frames. */
async function yieldToMain() {
  if (typeof globalThis.scheduler?.yield === "function") {
    await globalThis.scheduler.yield();
  } else {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** Hidden tabs pause instead of competing with the foreground app. */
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

/** Decode the document's audible layers into one offline mix. */
async function renderExportAudio(doc, duration, signal, { audioTrackIndex = 0 } = {}) {
  const layers = collectAudibleLayers(doc);
  if (!layers.length) return null;
  const OfflineContext =
    globalThis.OfflineAudioContext ?? globalThis.webkitOfflineAudioContext;
  if (!OfflineContext) return null;
  const sampleRate = 48000;
  const context = new OfflineContext(2, Math.max(1, Math.ceil(duration * sampleRate)), sampleRate);
  let scheduled = 0;
  for (const layer of layers) {
    signal?.throwIfAborted();
    try {
      const response = await fetch(layer.src);
      if (!response.ok) continue;
      const bytes = await response.arrayBuffer();
      let buffer;
      if (audioTrackIndex > 0) {
        const { decodeMp4AudioTrack, framesToPcm } = await import("./mp4_audio_decode.js");
        const decoded = await decodeMp4AudioTrack(new Uint8Array(bytes), audioTrackIndex);
        const pcm = framesToPcm(decoded.frames);
        buffer = context.createBuffer(pcm.channels.length, pcm.channels[0].length, pcm.sampleRate);
        pcm.channels.forEach((data, channel) => buffer.copyToChannel(data, channel));
      } else {
        buffer = await context.decodeAudioData(bytes);
      }
      const start = Math.max(0, layer.timing?.start ?? 0);
      if (start >= duration) continue;
      const speed = Math.max(0.01, layer.media?.speed ?? 1);
      const inPoint = Math.max(0, layer.media?.inPoint ?? 0);
      const length = Math.min(
        (buffer.duration - inPoint) / speed,
        duration - start,
        (layer.timing?.end ?? duration) - start,
      );
      if (!(length > 0)) continue;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = speed;
      const gain = context.createGain();
      const volume = Math.min(1, Math.max(0, layer.media?.volume ?? 1));
      const fadeIn = Math.min(length, Math.max(0, layer.media?.fadeIn ?? 0));
      const fadeOut = Math.min(length, Math.max(0, layer.media?.fadeOut ?? 0));
      gain.gain.setValueAtTime(fadeIn > 0 ? 0 : volume, start);
      if (fadeIn > 0) gain.gain.linearRampToValueAtTime(volume, start + fadeIn);
      if (fadeOut > 0) {
        gain.gain.setValueAtTime(volume, Math.max(start + fadeIn, start + length - fadeOut));
        gain.gain.linearRampToValueAtTime(0, start + length);
      }
      source.connect(gain);
      gain.connect(context.destination);
      source.start(start, inPoint, length * speed);
      scheduled += 1;
    } catch {
      // One unreadable layer must not discard the rest of the mix.
    }
  }
  if (!scheduled) return null;
  return context.startRendering();
}

/** Encode an offline mix with WebCodecs AAC into the MP4 muxer. */
export async function encodeExportAudio(buffer, muxer, codec = "aac") {
  const sampleRate = buffer.sampleRate;
  const channels = Math.min(2, buffer.numberOfChannels);
  const config = {
    codec: codec === "opus" ? "opus" : "mp4a.40.2",
    sampleRate,
    numberOfChannels: channels,
    bitrate: codec === "opus" ? 128_000 : 192_000,
  };
  const support = await globalThis.AudioEncoder?.isConfigSupported?.(config).catch(() => null);
  if (!support?.supported) return false;
  let error = null;
  const encoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (next) => { error = next; },
  });
  encoder.configure(config);
  const frames = buffer.length;
  const block = 1024;
  const channelData = Array.from({ length: channels }, (_, index) => buffer.getChannelData(index));
  for (let offset = 0; offset < frames; offset += block) {
    const count = Math.min(block, frames - offset);
    const planar = new Float32Array(count * channels);
    for (let channel = 0; channel < channels; channel += 1) {
      planar.set(channelData[channel].subarray(offset, offset + count), channel * count);
    }
    const data = new AudioData({
      format: "f32-planar",
      sampleRate,
      numberOfFrames: count,
      numberOfChannels: channels,
      timestamp: Math.round((offset / sampleRate) * 1e6),
      data: planar,
    });
    encoder.encode(data);
    data.close();
  }
  await encoder.flush();
  encoder.close();
  if (error) throw error;
  return true;
}

export async function pickAvcCodec(config) {
  for (const codec of AVC_CODECS) {
    try {
      const support = await globalThis.VideoEncoder.isConfigSupported({ ...config, codec });
      if (support?.supported) return codec;
    } catch {
      // Try the next profile/level.
    }
  }
  return null;
}

/**
 * Encode exact frames with WebCodecs and mux them into MP4. Returns null when
 * the codec or muxer is unavailable so the caller can keep the recorder path.
 */
async function exportDeterministicVideo(engine, { format, resolveCanvas, onProgress, signal, scale, quality = null, audioTrackIndex = 0 }) {
  if (!deterministicExportEligible(engine.getDocument(), format)) return null;
  if (typeof globalThis.VideoEncoder !== "function" || typeof globalThis.VideoFrame !== "function") return null;
  const doc = engine.getDocument();
  const { duration, fps } = getMotionTimeline(doc);
  const frameRate = Math.min(60, fps);
  const renderFrame = (time) => engine.exportPngCanvas(scale, resolveCanvas, { time, transparent: false });
  const initial = renderFrame(0);
  if (!initial) return null;
  const width = initial.width + (initial.width % 2);
  const height = initial.height + (initial.height % 2);
  const bitrate = sceneVideoBitrate(width, height, frameRate);
  const codec = await pickAvcCodec({ width, height, bitrate, framerate: frameRate });
  if (!codec) return null;
  const audible = collectAudibleLayers(doc);
  const audioBuffer = audible.length
    ? await renderExportAudio(doc, duration, signal, { audioTrackIndex }).catch(() => null)
    : null;
  // Losing the document's sound to gain deterministic frames is not a win:
  // keep the recorder path when the mix cannot be decoded or encoded.
  if (audible.length && !audioBuffer) return null;
  if (audioBuffer && typeof globalThis.AudioEncoder !== "function") return null;
  const { Muxer, ArrayBufferTarget } = await import("mp4-muxer");
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width, height },
    ...(audioBuffer
      ? { audio: { codec: "aac", sampleRate: audioBuffer.sampleRate, numberOfChannels: Math.min(2, audioBuffer.numberOfChannels) } }
      : {}),
    fastStart: "in-memory",
  });
  let encoderError = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => { encoderError = error; },
  });
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) return null;
  const paint = (frame) => {
    context.fillStyle = "#000000";
    context.fillRect(0, 0, width, height);
    if (frame) context.drawImage(frame, 0, 0);
  };
  const totalFrames = Math.max(1, Math.round(duration * frameRate));
  let maxRenderMs = 0;
  let maxEncodeMs = 0;
  try {
    encoder.configure({ codec, width, height, bitrate, framerate: frameRate, latencyMode: "quality" });
    for (let index = 0; index < totalFrames; index += 1) {
      signal?.throwIfAborted();
      await waitUntilVisible(signal);
      if (engine.getDocument() !== doc) throw new Error("EXPORT_VIDEO_CHANGED");
      if (encoderError) throw encoderError;
      const renderStart = performance.now();
      paint(renderFrame(index / frameRate));
      const renderMs = performance.now() - renderStart;
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((index * 1e6) / frameRate),
        duration: Math.round(1e6 / frameRate),
      });
      const encodeStart = performance.now();
      encoder.encode(frame, { keyFrame: index % Math.max(1, frameRate * 2) === 0 });
      const encodeMs = performance.now() - encodeStart;
      frame.close();
      maxRenderMs = Math.max(maxRenderMs, renderMs);
      maxEncodeMs = Math.max(maxEncodeMs, encodeMs);
      if (encoder.encodeQueueSize > 8) {
        await new Promise((resolve) => {
          const wait = () => (encoder.encodeQueueSize <= 4 ? resolve() : setTimeout(wait, 4));
          wait();
        });
      }
      // One frame at full document size can exceed a long-task budget, so
      // yield after every frame; the next paint gets input, resize and AI work
      // a chance to run.
      await yieldToMain();
      if (index % 4 === 0) {
        onProgress?.(index / totalFrames, {
          frame: index,
          totalFrames,
          renderMs,
          encodeMs,
          maxRenderMs,
          maxEncodeMs,
          encodeQueueSize: encoder.encodeQueueSize,
        });
      }
    }
    await encoder.flush();
    if (encoderError) throw encoderError;
    if (audioBuffer) {
      const encoded = await encodeExportAudio(audioBuffer, muxer);
      if (!encoded) return null;
    }
    muxer.finalize();
    onProgress?.(1);
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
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
export async function exportSceneVideo(engine, { format, resolveCanvas, onProgress, signal, scale = 1, quality = null, audioTrackIndex = 0 }) {
  signal?.throwIfAborted();
  const deterministic = await exportDeterministicVideo(engine, {
    format, resolveCanvas, onProgress, signal, scale, quality, audioTrackIndex,
  }).catch((error) => {
    if (signal?.aborted || error?.message === "EXPORT_VIDEO_CHANGED") throw error;
    return null;
  });
  if (deterministic) return deterministic;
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
  // The fallback cannot select a track; keep it on the first one explicitly.
  const fallbackTrack = resolveAudioTrackIndex({ deterministic: false, requested: audioTrackIndex });
  const audio = await createExportAudio(doc, signal, { audioTrackIndex: fallbackTrack }).catch(() => null);
  paint(initial);
  const stream = canvas.captureStream(frameRate);
  for (const track of audio?.tracks ?? []) stream.addTrack(track);
  let recorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: sceneVideoBitrate(canvas.width, canvas.height, frameRate, quality),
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

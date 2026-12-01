import { normalizeVideoSpeed } from "./scene-video.js";
import { getImageBlob } from "../store/db.js";

/**
 * Owns one HTMLVideoElement per video layer. Each layer plays on its own loop;
 * the stage asks for the current frame and is asked to repaint while any clip
 * is playing. There is no shared timeline.
 */
export function createVideoLayerRuntime(onChange, onError) {
  const entries = new Map();
  let disposed = false;
  let frameRequest = 0;

  function paintLoop() {
    frameRequest = 0;
    if (disposed) return;
    const anyPlaying = [...entries.values()].some((entry) => entry.ready && !entry.video.paused);
    onChange();
    if (anyPlaying) frameRequest = requestAnimationFrame(paintLoop);
  }

  function schedulePaint() {
    if (!frameRequest && typeof requestAnimationFrame === "function") {
      frameRequest = requestAnimationFrame(paintLoop);
    }
  }

  function syncPlayback(entry, media = {}) {
    const { video } = entry;
    if (entry.media !== media) {
      entry.media = media;
      video.loop = media.loop !== false;
      video.muted = Boolean(media.muted);
      video.volume = Math.max(0, Math.min(1, media.volume ?? 1));
      // Loading a new source restores the element's default playback rate.
      video.defaultPlaybackRate = normalizeVideoSpeed(media.speed);
      video.playbackRate = video.defaultPlaybackRate;
    }
    if (!entry.ready || video.seeking || !Number.isFinite(video.duration)) return;
    const start = Math.min(Math.max(0, media.inPoint ?? 0), Math.max(0, video.duration - 0.001));
    const end = Math.min(video.duration, media.outPoint ?? video.duration);
    if (video.currentTime < start) video.currentTime = start;
    else if (end > start && end < video.duration && video.currentTime >= end) {
      if (video.loop) video.currentTime = start;
      else {
        video.pause();
        if (video.currentTime > end) video.currentTime = end;
      }
    }
  }

  function ensure(node) {
    const current = entries.get(node.id);
    if (current && current.src === node.src && current.assetId === node.assetId) {
      syncPlayback(current, node.media);
      return;
    }
    if (current) release(node.id, current);
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.preload = "auto";
    video.playsInline = true;
    const entry = { src: node.src, assetId: node.assetId, objectUrl: null, video, ready: false };
    entries.set(node.id, entry);
    syncPlayback(entry, node.media);
    video.addEventListener("loadeddata", () => {
      if (disposed || entries.get(node.id) !== entry) return;
      entry.ready = true;
      syncPlayback(entry, entry.media);
      video.play().catch(() => {});
      schedulePaint();
      onChange();
    });
    video.addEventListener("error", () => {
      if (disposed || entries.get(node.id) !== entry) return;
      onError(node.id, new Error("Video decode failed"));
    });
    if (node.assetId) {
      void getImageBlob(node.assetId).then(blob => {
        if (disposed || entries.get(node.id) !== entry) return;
        if (blob) {
          entry.objectUrl = URL.createObjectURL(blob);
          video.src = entry.objectUrl;
        } else if (node.src) video.src = node.src;
        else onError(node.id, new Error("Video source is unavailable"));
      }).catch(error => {
        if (!disposed && entries.get(node.id) === entry) onError(node.id, error);
      });
    } else if (node.src) video.src = node.src;
    else onError(node.id, new Error("Video source is unavailable"));
  }

  /** The element to draw for this layer, or null while it is still loading. */
  function frame(node) {
    const entry = entries.get(node.id);
    return entry?.ready ? entry.video : null;
  }

  function release(id, entry) {
    entries.delete(id);
    entry.video.pause();
    entry.video.removeAttribute("src");
    entry.video.load();
    if (entry.objectUrl) URL.revokeObjectURL(entry.objectUrl);
  }

  function prune(ids) {
    for (const [id, entry] of entries) {
      if (!ids.has(id)) release(id, entry);
    }
  }

  function dispose() {
    disposed = true;
    if (frameRequest && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frameRequest);
    prune(new Set());
  }

  return { ensure, frame, prune, dispose };
}

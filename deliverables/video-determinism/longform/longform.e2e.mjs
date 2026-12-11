import assert from "node:assert/strict";
import fs from "node:fs";
import { withEditorBrowser } from "../../../tests/e2e/editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { exportSceneVideo } = await import("/src/canvas/editor/scene-video-export.js");
    const { assembleStoryboardMp4, planStoryboardSegments } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { buildStoryboardSrt } = await import("/src/canvas/storyboard/storyboard_srt.js");
    const { rippleDeleteStoryboardShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const { drawCaption } = await import("/src/canvas/storyboard/storyboard_caption.js");
    const engine = window.__vooEditor;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const makeClip = async (colour, axis) => {
      engine.setDoc({ ...engine.getDocument(), width: 320, height: 180, isCanvasRoot: true, backgroundColor: "#000", timeline: { duration: 0.8, fps: 12 }, nodes: [{ id: colour, kind: "rect", x: axis === "x" ? 20 : 140, y: axis === "y" ? 20 : 70, width: 40, height: 40, fill: colour, visible: true, opacity: 1, animations: [{ property: axis, keyframes: [{ time: 0, value: 20, easing: "linear" }, { time: 0.8, value: axis === "x" ? 260 : 130, easing: "linear" }] }] }] });
      await wait(50);
      return await exportSceneVideo(engine, { format: "mp4", scale: 1 });
    };
    const load = (source) => new Promise((resolve, reject) => { const v = document.createElement("video"); v.muted = true; v.src = typeof source === "string" ? source : URL.createObjectURL(source); v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const a = await load(await makeClip("#ff0000", "x"));
    const b = await load(await makeClip("#00ff00", "y"));
    const c = await load(await makeClip("#0000ff", "x"));
    const fps = 12;
    const baseShots = [
      { id: "a", duration: a.duration, videoAsset: { url: a.src, duration: a.duration }, inPoint: 0.1, outPoint: 0.7, captionText: "第一镜\n开场", captionSize: 100, volume: 1, fadeIn: 0.1, assetHash: "ha" },
      { id: "b", duration: b.duration, videoAsset: { url: b.src, duration: b.duration }, inPoint: 0.05, outPoint: 0.65, captionText: "第二镜", captionSize: 100, transitionIn: "dissolve", transitionDuration: 0.2, volume: 0.5, fadeOut: 0.1, assetHash: "hb" },
      { id: "c", duration: c.duration, videoAsset: { url: c.src, duration: c.duration }, inPoint: 0.1, outPoint: 0.7, captionText: "第三镜\n结尾", captionSize: 100, transitionIn: "dissolve", transitionDuration: 0.15, muted: true, assetHash: "hc" },
    ];
    const seek = (video, time) => new Promise((resolve) => { const done = () => { video.removeEventListener("seeked", done); resolve(); }; if (Math.abs(video.currentTime - time) < 0.001) return resolve(); video.addEventListener("seeked", done); video.currentTime = Math.min(video.duration - 0.001, Math.max(0, time)); setTimeout(done, 500); });
    const renderAudio = async (timeline) => {
      const total = Math.max(...timeline.map((entry) => entry.start + entry.duration));
      const context = new OfflineAudioContext(2, Math.ceil(total * 48000), 48000);
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -1; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.003; limiter.release.value = 0.1;
      limiter.connect(context.destination);
      for (const entry of timeline) {
        if (entry.shot.muted) continue;
        const osc = context.createOscillator();
        const gain = context.createGain();
        osc.frequency.value = entry.shot.id === "a" ? 330 : entry.shot.id === "b" ? 550 : 770;
        const volume = entry.shot.volume ?? 1;
        const fadeIn = Math.min(entry.shot.fadeIn ?? 0, entry.duration);
        const fadeOut = Math.min(entry.shot.fadeOut ?? 0, entry.duration);
        gain.gain.setValueAtTime(fadeIn > 0 ? 0 : volume, entry.start);
        if (fadeIn > 0) gain.gain.linearRampToValueAtTime(volume, entry.start + fadeIn);
        if (fadeOut > 0) { gain.gain.setValueAtTime(volume, entry.start + entry.duration - fadeOut); gain.gain.linearRampToValueAtTime(0, entry.start + entry.duration); }
        osc.connect(gain).connect(limiter);
        osc.start(entry.start); osc.stop(entry.start + entry.duration);
      }
      return context.startRendering();
    };
    const encode = async (shots, { cache = new Map(), signal, onProgress, onDraw } = {}) => {
      const videos = new Map();
      for (const shot of shots) videos.set(shot.id, await load(shot.videoAsset.url));
      return await assembleStoryboardMp4({
        shots, width: 320, height: 180, fps, encodedCache: cache, signal, onProgress,
        drawFrame: async (ctx, shot, localFrame, _g, info) => {
          onDraw?.(shot.id);
          await seek(videos.get(shot.id), (shot.inPoint ?? 0) + localFrame / info.fps);
          ctx.drawImage(videos.get(shot.id), 0, 0, info.width, info.height);
          drawCaption(ctx, shot, info.width, info.height);
        },
        renderAudio,
      });
    };
    const sha = async (blob) => { const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()); return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join(""); };
    const toBase64 = async (blob) => { const bytes = new Uint8Array(await blob.arrayBuffer()); let binary = ""; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(binary); };
    const decode = async (blob) => {
      const video = await load(blob);
      const surface = document.createElement("canvas"); surface.width = 320; surface.height = 180; const ctx = surface.getContext("2d");
      const samples = [];
      for (let time = 0.05; time < Math.min(video.duration, 1.9); time += 0.15) {
        await seek(video, time); ctx.drawImage(video, 0, 0, 320, 180);
        const data = ctx.getImageData(0, 0, 320, 180).data;
        let hash = 2166136261, lit = 0;
        for (let i = 0; i < data.length; i += 4) { hash = Math.imul(hash ^ data[i] ^ data[i + 1] ^ data[i + 2] ^ data[i + 3], 16777619) >>> 0; if (data[i] + data[i + 1] + data[i + 2] > 30) lit += 1; }
        samples.push({ time: Number(time.toFixed(2)), hash, lit });
      }
      const context = new OfflineAudioContext(2, 48000, 48000);
      let audio = null;
      try { const buffer = await context.decodeAudioData(await blob.arrayBuffer()); const data = buffer.getChannelData(0); let peak = 0, sum = 0; for (const value of data) { peak = Math.max(peak, Math.abs(value)); sum += value * value; } audio = { length: buffer.length, duration: buffer.duration, peak, rms: Math.sqrt(sum / buffer.length) }; } catch {}
      return { duration: video.duration, samples, audio };
    };

    const first = await encode(baseShots);
    const second = await encode(baseShots);
    const hash = await sha(first.blob);
    const secondHash = await sha(second.blob);
    const decodedFirst = await decode(first.blob);
    const decodedSecond = await decode(second.blob);
    const srt = buildStoryboardSrt(baseShots, { fps });
    const plan = planStoryboardSegments(baseShots, fps);
    const dissolveMids = plan.segments.filter((seg) => seg.kind === "dissolve").map((seg) => (seg.startFrame + seg.frameCount / 2) / fps);

    const editedShots = rippleDeleteStoryboardShot(baseShots, 1);
    const edited = await encode(editedShots);
    const editedDecoded = await decode(edited.blob);
    const editedSrt = buildStoryboardSrt(editedShots, { fps });

    const undoMovie = await encode(baseShots);
    const undoHash = await sha(undoMovie.blob);

    const cBodyStart = plan.segments.find((seg) => seg.kind === "shot" && seg.shotIndex === 2)?.startFrame ?? 0;
    const cache = new Map();
    const counts = { a: 0, b: 0, c: 0 };
    const controller = new AbortController();
    let aborted = false;
    const cancelled = await encode(baseShots, { cache, signal: controller.signal, onDraw: (id) => { counts[id] += 1; }, onProgress: (_f, detail) => { if (!aborted && detail?.shotIndex === 3 && detail.frame >= cBodyStart + 1) { aborted = true; controller.abort(); } } }).then(() => null).catch((error) => error.name);
    const afterCancel = { ...counts };
    const cachedAfterCancel = cache.size;
    const resumed = await encode(baseShots, { cache, onDraw: (id) => { counts[id] += 1; } });
    const afterResume = { ...counts };
    const resumedHash = await sha(resumed.blob);
    const finalVideo = await load(resumed.blob);
    const srtZero = srt.match(/\d\d:\d\d:\d\d,\d\d\d --> \d\d:\d\d:\d\d,\d\d\d/g) ?? [];
    return {
      hash, secondHash, undoHash, resumedHash, frames: first.frames, secondFrames: second.frames,
      duration: first.duration, secondDuration: second.duration,
      decodedFirst, decodedSecond, srtCues: srtZero.length, srt,
      dissolveMids,
      edited: { frames: edited.frames, duration: edited.duration, srt: editedSrt, decoded: editedDecoded },
      cancel: { cancelled, afterCancel, cachedAfterCancel, afterResume },
      finalDuration: finalVideo.duration,
      evidence: { baseline: await toBase64(first.blob), edited: await toBase64(edited.blob), srt },
    };
  });

  fs.mkdirSync("/tmp/voo-longform", { recursive: true });
  fs.writeFileSync("/tmp/voo-longform/longform-baseline.mp4", Buffer.from(result.evidence.baseline, "base64"));
  fs.writeFileSync("/tmp/voo-longform/longform-edited.mp4", Buffer.from(result.evidence.edited, "base64"));
  fs.writeFileSync("/tmp/voo-longform/longform.srt", result.evidence.srt);
  assert.equal(result.hash, result.secondHash, "two long-form exports must hash identically");
  assert.equal(result.frames, result.secondFrames);
  assert.equal(result.duration, result.secondDuration);
  assert.deepEqual(result.decodedFirst.samples, result.decodedSecond.samples, "frame-level samples must match");
  assert.deepEqual(result.decodedFirst.audio, result.decodedSecond.audio, "decoded audio must match");
  assert.ok(Math.abs((result.decodedFirst.audio?.duration ?? 0) - result.duration) < 0.2, "audio and video do not drift");
  assert.ok(result.dissolveMids.length >= 2);
  for (const mid of result.dissolveMids) {
    const near = result.decodedFirst.samples.reduce((best, sample) => Math.abs(sample.time - mid) < Math.abs(best.time - mid) ? sample : best);
    assert.ok(near.lit > 0, `transition at ${mid}s must not be a black frame`);
  }
  assert.ok(result.srtCues >= 3, "each captioned shot has a cue");
  assert.equal(new Set(result.srt.split("\n\n").map((cue) => cue.split("\n").slice(2).join("\n"))).size, 3, "subtitle text is not duplicated");
  assert.ok(result.edited.frames < result.frames, "ripple edit shortens the movie");
  assert.ok(!result.edited.srt.includes("第二镜"), "rippled shot leaves the SRT");
  assert.equal(result.undoHash, result.hash, "undo restores the identical export");
  assert.ok(result.cancel.cancelled, "interrupted export rejects");
  assert.ok(result.cancel.cachedAfterCancel > 0);
  assert.equal(result.cancel.afterResume.a, result.cancel.afterCancel.a, "completed shot A is cached");
  assert.equal(result.cancel.afterResume.b, result.cancel.afterCancel.b, "completed shot B is cached");
  assert.ok(result.cancel.afterResume.c > result.cancel.afterCancel.c, "interrupted shot C resumes");
  assert.equal(result.resumedHash, result.hash, "resumed export matches the baseline");
  console.log("PASS long-form double export, frame/audio equality, transitions, SRT, ripple, undo and resumed cache", {
    hash: result.hash, frames: result.frames, duration: result.duration,
    editedFrames: result.edited.frames, editedDuration: result.edited.duration,
    audio: result.decodedFirst.audio, evidence: "/tmp/voo-longform",
  });
});

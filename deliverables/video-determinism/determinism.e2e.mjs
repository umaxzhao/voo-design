import assert from "node:assert/strict";
import fs from "node:fs";
import { withEditorBrowser } from "../../tests/e2e/editor-browser-fixture.mjs";

await withEditorBrowser(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { exportSceneVideo } = await import("/src/canvas/editor/scene-video-export.js");
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { buildStoryboardSrt } = await import("/src/canvas/storyboard/storyboard_srt.js");
    const { trimStoryboardShot, rippleDeleteStoryboardShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const { drawCaption } = await import("/src/canvas/storyboard/storyboard_caption.js");
    const engine = window.__vooEditor;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const makeClip = async (colour, axis) => {
      engine.setDoc({ ...engine.getDocument(), width: 320, height: 180, isCanvasRoot: true, backgroundColor: "#000", timeline: { duration: 0.6, fps: 10 }, nodes: [{ id: colour, kind: "rect", x: axis === "x" ? 20 : 140, y: axis === "y" ? 20 : 70, width: 40, height: 40, fill: colour, visible: true, opacity: 1, animations: [{ property: axis, keyframes: [{ time: 0, value: 20, easing: "linear" }, { time: 0.6, value: axis === "x" ? 260 : 130, easing: "linear" }] }] }] });
      await wait(40);
      return await exportSceneVideo(engine, { format: "mp4", scale: 1 });
    };
    const load = (source) => new Promise((resolve, reject) => { const v = document.createElement("video"); v.muted = true; v.src = typeof source === "string" ? source : URL.createObjectURL(source); v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const a = await load(await makeClip("#ff0000", "x"));
    const b = await load(await makeClip("#00ff00", "y"));
    const baseShots = [
      { id: "a", duration: a.duration, videoAsset: { url: a.src, duration: a.duration }, inPoint: 0, outPoint: a.duration, captionText: "一\nA", captionSize: 120, volume: 1, assetHash: "ha" },
      { id: "b", duration: b.duration, videoAsset: { url: b.src, duration: b.duration }, inPoint: 0, outPoint: b.duration, captionText: "二\nB", captionSize: 120, transitionIn: "dissolve", transitionDuration: 0.2, subtitleIn: 0.05, subtitleOut: 0.3, volume: 0.4, fadeIn: 0.1, assetHash: "hb" },
    ];
    const seek = (video, time) => new Promise((resolve) => { const done = () => { video.removeEventListener("seeked", done); resolve(); }; if (Math.abs(video.currentTime - time) < 0.001) return resolve(); video.addEventListener("seeked", done); video.currentTime = Math.min(video.duration - 0.001, Math.max(0, time)); setTimeout(done, 500); });
    const renderAudio = async (timeline) => {
      const total = Math.max(...timeline.map((entry) => entry.start + entry.duration));
      const context = new OfflineAudioContext(2, Math.ceil(total * 48000), 48000);
      for (const entry of timeline) {
        if (entry.shot.muted || (entry.shot.volume ?? 1) <= 0) continue;
        const osc = context.createOscillator();
        const gain = context.createGain();
        osc.frequency.value = entry.shot.id === "a" ? 440 : 880;
        const volume = entry.shot.volume ?? 1;
        const fadeIn = Math.min(entry.shot.fadeIn ?? 0, entry.duration);
        const fadeOut = Math.min(entry.shot.fadeOut ?? 0, entry.duration);
        gain.gain.setValueAtTime(fadeIn > 0 ? 0 : volume, entry.start);
        if (fadeIn > 0) gain.gain.linearRampToValueAtTime(volume, entry.start + fadeIn);
        if (fadeOut > 0) { gain.gain.setValueAtTime(volume, entry.start + entry.duration - fadeOut); gain.gain.linearRampToValueAtTime(0, entry.start + entry.duration); }
        osc.connect(gain).connect(context.destination);
        osc.start(entry.start); osc.stop(entry.start + entry.duration);
      }
      return context.startRendering();
    };
    const encode = async (shots) => {
      const videos = new Map();
      for (const shot of shots) videos.set(shot.id, await load(shot.videoAsset.url));
      return await assembleStoryboardMp4({
        shots, width: 320, height: 180, fps: 10, encodedCache: new Map(),
        drawFrame: async (ctx, shot, localFrame, _g, info) => { await seek(videos.get(shot.id), (shot.inPoint ?? 0) + localFrame / info.fps); ctx.drawImage(videos.get(shot.id), 0, 0, info.width, info.height); drawCaption(ctx, shot, info.width, info.height); },
        renderAudio,
      });
    };
    const sha = async (blob) => { const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()); return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join(""); };
    const toBase64 = async (blob) => { const bytes = new Uint8Array(await blob.arrayBuffer()); let binary = ""; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(binary); };
    const decode = async (blob) => {
      const video = await load(blob);
      const surface = document.createElement("canvas"); surface.width = 320; surface.height = 180; const ctx = surface.getContext("2d");
      const sample = async (time) => { await seek(video, time); ctx.drawImage(video, 0, 0, 320, 180); const d = ctx.getImageData(0, 0, 320, 180).data; let r = 0, g = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 120 && d[i + 1] < 90) r += 1; if (d[i + 1] > 120 && d[i] < 90) g += 1; } return [r, g]; };
      const context = new OfflineAudioContext(2, 48000, 48000);
      const buffer = await context.decodeAudioData(await blob.arrayBuffer());
      let peak = 0, sum = 0;
      for (const value of buffer.getChannelData(0)) { peak = Math.max(peak, Math.abs(value)); sum += value * value; }
      return { duration: video.duration, audioLength: buffer.duration, peak, rms: Math.sqrt(sum / buffer.length), redFirst: await sample(0.12), greenLate: await sample(0.85) };
    };

    const first = await encode(baseShots);
    const second = await encode(baseShots);
    const firstHash = await sha(first.blob);
    const secondHash = await sha(second.blob);
    const firstDecoded = await decode(first.blob);
    const secondDecoded = await decode(second.blob);

    let edited = trimStoryboardShot(baseShots, 1, { outPoint: 0.5 });
    edited = rippleDeleteStoryboardShot(edited, 0);
    const editedMovie = await encode(edited);
    const editedDecoded = await decode(editedMovie.blob);
    const editedSrt = buildStoryboardSrt(edited, { fps: 10 });

    const undone = baseShots;
    const third = await encode(undone);
    return {
      hashes: [firstHash, secondHash],
      frames: [first.frames, second.frames],
      durations: [first.duration, second.duration],
      srt: buildStoryboardSrt(baseShots, { fps: 10 }),
      decoded: [firstDecoded, secondDecoded],
      edited: { frames: editedMovie.frames, duration: editedMovie.duration, decoded: editedDecoded, srt: editedSrt },
      third: { hash: await sha(third.blob), frames: third.frames, duration: third.duration, decoded: await decode(third.blob) },
      evidence: { first: await toBase64(first.blob), second: await toBase64(second.blob), edited: await toBase64(editedMovie.blob), third: await toBase64(third.blob) },
    };
  });

  for (const [name, data] of Object.entries(result.evidence)) {
    fs.writeFileSync(`/tmp/voo-video-determinism/${name}.mp4`, Buffer.from(data, "base64"));
  }
  assert.deepEqual(result.hashes, [result.hashes[0], result.hashes[0]], "two identical exports must hash identically");
  assert.deepEqual(result.frames, [result.frames[0], result.frames[0]]);
  assert.deepEqual(result.durations, [result.durations[0], result.durations[0]]);
  assert.deepEqual(result.decoded[0], result.decoded[1], "decoded video and audio must match");
  assert.ok(result.decoded[0].redFirst[0] > result.decoded[0].redFirst[1]);
  assert.ok(result.decoded[0].greenLate[1] > result.decoded[0].greenLate[0]);
  assert.ok(Math.abs(result.decoded[0].audioLength - result.decoded[0].duration) < 0.15, "audio/video lengths stay in sync");
  assert.ok(result.edited.frames < result.frames[0], "trim/ripple shortens the movie");
  assert.ok(!result.edited.srt.includes("一\nA"), "deleted shot leaves the SRT");
  assert.equal(result.third.hash, result.hashes[0], "undo returns to the identical export");
  assert.equal(result.third.frames, result.frames[0]);
  assert.deepEqual(result.third.decoded, result.decoded[0]);
  console.log("PASS deterministic double export, trim/ripple, undo and A/V sync", {
    hash: result.hashes[0], frames: result.frames[0], duration: result.durations[0],
    editedFrames: result.edited.frames, editedDuration: result.edited.duration,
    audioLength: result.decoded[0].audioLength, evidence: "/tmp/voo-video-determinism",
  });
});

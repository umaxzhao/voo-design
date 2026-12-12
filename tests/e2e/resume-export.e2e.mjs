import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";

const CLIP = "/tmp/video-compat/multi_audio.mp4";
const server = http.createServer((req, res) => {
  const stat = fs.statSync(CLIP);
  const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || "");
  const type = "video/mp4";
  if (range) { const start = Number(range[1]); const end = range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1; res.writeHead(206, { "Content-Type": type, "Content-Length": end - start + 1, "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "*" }); fs.createReadStream(CLIP, { start, end }).pipe(res); return; }
  res.writeHead(200, { "Content-Type": type, "Content-Length": stat.size, "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "*" });
  fs.createReadStream(CLIP).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/clip.mp4`;

await withEditorBrowser(async ({ page }) => {
  const report = await page.evaluate(async ({ url }) => {
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const { createIndexedDbEncodedCache } = await import("/src/canvas/storyboard/storyboard_encoded_cache.js");
    const load = (u) => new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = u; v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const video = await load(url);
    const shots = [
      createShot({ duration: video.duration, videoAsset: { url, duration: video.duration, width: video.videoWidth, height: video.videoHeight }, inPoint: 0.2, outPoint: 1.2, assetHash: "ha", state: "approved" }),
      createShot({ duration: video.duration, videoAsset: { url, duration: video.duration, width: video.videoWidth, height: video.videoHeight }, inPoint: 0.2, outPoint: 1.2, assetHash: "hb", state: "approved", captionText: "二" }),
    ];
    const seek = (v, time) => new Promise((resolve) => { let settled = false; const finish = () => { if (settled) return; settled = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); }; v.addEventListener("seeked", finish, { once: true }); v.currentTime = Math.min(v.duration - 0.001, time); setTimeout(finish, 1500); });
    const sha = async (blob) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const run = async (cache, { signal, onProgress, onDraw, retries = 1 } = {}) => {
      const videos = new Map();
      for (const shot of shots) videos.set(shot.id, await load(shot.videoAsset.url));
      return await assembleStoryboardMp4({
        shots, width: 320, height: 180, fps: 10, encodedCache: cache, signal, onProgress, retries,
        drawFrame: async (ctx, shot, localFrame, _g, info) => { onDraw?.(shot.id); await seek(videos.get(shot.id), (shot.inPoint ?? 0) + localFrame / info.fps); ctx.drawImage(videos.get(shot.id), 0, 0, info.width, info.height); },
        renderAudio: async (timeline) => {
          const { decodeMp4AudioTrack, framesToPcm } = await import("/src/canvas/editor/mp4_audio_decode.js");
          const total = Math.max(...timeline.map((entry) => entry.start + entry.duration));
          const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
          const decoded = await decodeMp4AudioTrack(bytes, 1);
          const pcm = framesToPcm(decoded.frames);
          const context = new OfflineAudioContext(pcm.channels.length, Math.max(1, Math.ceil(total * pcm.sampleRate)), pcm.sampleRate);
          const buffer = context.createBuffer(pcm.channels.length, Math.min(pcm.channels[0].length, Math.ceil(total * pcm.sampleRate)), pcm.sampleRate);
          pcm.channels.forEach((data, channel) => buffer.copyToChannel(data.subarray(0, buffer.length), channel));
          return buffer;
        },
      });
    };
    const scenario = async (scope) => {
      const cache = createIndexedDbEncodedCache(scope);
      await cache.clear();
      const baseline = await run(cache);
      const baselineHash = await sha(baseline.blob);
      await cache.clear();
      const controller = new AbortController();
      const counts = Object.fromEntries(shots.map((shot) => [shot.id, 0]));
      let aborted = false;
      const cancelReason = await run(cache, { signal: controller.signal, onDraw: (id) => { counts[id] += 1; }, onProgress: (_f, detail) => { if (!aborted && detail?.shotIndex === 2 && detail.frame >= 2) { aborted = true; controller.abort(); } } }).then(() => null).catch((error) => error.name);
      const cachedAfterCancel = await cache.count();
      const afterCancelCounts = { ...counts };
      const resumed = await run(cache, { onDraw: (id) => { counts[id] += 1; } });
      const resumedHash = await sha(resumed.blob);
      const afterResumeCounts = { ...counts };
      const va = await load(URL.createObjectURL(baseline.blob));
      const vb = await load(URL.createObjectURL(resumed.blob));
      const pixels = (video) => {
        const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 180;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, 320, 180);
        return ctx.getImageData(0, 0, 320, 180).data;
      };
      let meanAbsMax = 0;
      let pixelMax = 0;
      for (const time of [0.1, 0.4, 0.7, 1.0, 1.3, 1.6]) {
        await seek(va, time); await seek(vb, time);
        const a = pixels(va); const b = pixels(vb);
        let sum = 0; let max = 0;
        for (let i = 0; i < a.length; i += 4) {
          for (let c = 0; c < 3; c += 1) { const d = Math.abs(a[i + c] - b[i + c]); sum += d; max = Math.max(max, d); }
        }
        meanAbsMax = Math.max(meanAbsMax, sum / ((a.length / 4) * 3));
        pixelMax = Math.max(pixelMax, max);
      }
      const decode = async (blob) => { try { return await new OfflineAudioContext(2, 48000, 48000).decodeAudioData(await blob.arrayBuffer()); } catch { return null; } };
      const audioA = await decode(baseline.blob);
      const audioB = await decode(resumed.blob);
      let audioMaxDiff = null;
      if (audioA && audioB) {
        const a = audioA.getChannelData(0); const b = audioB.getChannelData(0);
        let max = 0; const length = Math.min(a.length, b.length);
        for (let i = 0; i < length; i += 1) max = Math.max(max, Math.abs(a[i] - b[i]));
        audioMaxDiff = max;
      }
      const hzOf = (buffer) => {
        if (!buffer) return null;
        const data = buffer.getChannelData(0);
        const from = Math.floor(buffer.sampleRate * 0.2);
        const to = Math.min(data.length, Math.floor(buffer.sampleRate * 0.8));
        let crossings = 0;
        for (let i = from + 1; i < to; i += 1) if ((data[i - 1] < 0) !== (data[i] < 0)) crossings += 1;
        return crossings / ((to - from) / buffer.sampleRate);
      };
      return { scope, cancelReason, cachedAfterCancel, baselineHash, resumedHash, equal: baselineHash === resumedHash, afterCancelCounts, afterResumeCounts, frames: [baseline.frames, resumed.frames], equivalence: { meanAbsMax, pixelMax, audioMaxDiff, audioLengths: [audioA?.length ?? null, audioB?.length ?? null], audioHz: [hzOf(audioA), hzOf(audioB)] } };
    };
    return [await scenario("resume-one"), await scenario("resume-two")];
  }, { url });
  fs.writeFileSync("/tmp/resume-report.json", JSON.stringify(report, null, 2));
  for (const scenario of report) {
    assert.ok(scenario.cachedAfterCancel > 0, "cancel keeps completed segments");
    assert.equal(scenario.equivalence.meanAbsMax, 0, "resumed frames match");
    assert.equal(scenario.equivalence.pixelMax, 0, "no pixel spike");
    assert.equal(scenario.equivalence.audioMaxDiff, 0, "resumed audio matches");
    const [firstShot, secondShot] = Object.keys(scenario.afterCancelCounts);
    assert.equal(scenario.afterResumeCounts[firstShot], scenario.afterCancelCounts[firstShot], "completed shot is reused");
    assert.ok(scenario.afterResumeCounts[secondShot] > scenario.afterCancelCounts[secondShot], "interrupted shot resumes");
    assert.ok(Math.abs((scenario.equivalence.audioHz[0] ?? 0) - 1760) < 30, "the real second track is 880Hz");
  }
  console.log(`PASS resume equivalence for ${report.length} scenarios`);
});
server.close();

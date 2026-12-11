const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const BASE = "http://192.168.3.153:8765";
const FILES = ["mp4_h264.mp4", "mp4_hevc.mp4", "webm_vp8.webm", "webm_vp9.webm", "clip.mov", "long_gop.mp4", "vfr.mp4", "fps2997.mp4", "fps25.mp4"];
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const evaluateStable = async (fn, arg) => {
    try { return await page.evaluate(fn, arg); }
    catch (error) { if (!/Execution context was destroyed/i.test(String(error))) throw error; await page.waitForTimeout(2500); return await page.evaluate(fn, arg); }
  };
  const report = await evaluateStable(async ({ base, files }) => {
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const { renderStoryboardAudio } = await import("/src/canvas/storyboard/storyboard_audio.js");
    const rows = [];
    for (const name of files) {
      const url = `${base}/${name}`;
      const row = { file: name, url };
      const video = await new Promise((resolve) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = () => resolve(null); });
      if (!video) { row.loaded = false; row.error = "VIDEO_METADATA_FAILED"; rows.push(row); continue; }
      row.loaded = true;
      row.duration = video.duration;
      row.size = [video.videoWidth, video.videoHeight];
      const offsets = [];
      const seek = (time) => new Promise((resolve) => {
        const target = Math.min(video.duration - 0.001, Math.max(0, time));
        if (Math.abs(video.currentTime - target) < 0.001) return resolve();
        let settled = false; let timer = 0;
        const done = (mediaTime) => { if (settled) return; settled = true; clearTimeout(timer); video.removeEventListener("seeked", onSeeked); offsets.push(Number(((mediaTime ?? video.currentTime) - target).toFixed(3))); resolve(); };
        const onSeeked = () => {
          if (typeof video.requestVideoFrameCallback === "function") {
            video.requestVideoFrameCallback((_, meta) => done(meta.mediaTime));
            setTimeout(() => done(video.currentTime), 50);
          } else requestAnimationFrame(() => done(video.currentTime));
        };
        video.addEventListener("seeked", onSeeked, { once: true });
        video.currentTime = target;
        timer = setTimeout(() => done(video.currentTime), 800);
      });
      const shot = createShot({ duration: video.duration, videoAsset: { url, duration: video.duration, width: video.videoWidth, height: video.videoHeight }, inPoint: 0.2, outPoint: Math.min(video.duration, 0.8) });
      try {
        const movie = await assembleStoryboardMp4({
          shots: [shot], width: 320, height: 180, fps: 10,
          drawFrame: async (ctx, shot, localFrame, _g, info) => { await seek((shot.inPoint ?? 0) + localFrame / info.fps); ctx.drawImage(video, 0, 0, info.width, info.height); },
          renderAudio: (timeline) => renderStoryboardAudio({ entries: timeline, decode: async (context, source) => context.decodeAudioData(await (await fetch(source)).arrayBuffer()) }).then((mix) => mix.buffer),
        });
        let audioDuration = null;
        try { const audioContext = new OfflineAudioContext(2, 48000, 48000); const buffer = await audioContext.decodeAudioData(await movie.blob.arrayBuffer()); audioDuration = buffer.duration; } catch {}
        row.output = { ok: true, frames: movie.frames, duration: movie.duration, audioDuration };
      } catch (error) {
        row.output = { ok: false, error: error.code ?? String(error.message ?? error) };
      }
      row.seek = offsets.length ? { count: offsets.length, maxAbs: Math.max(...offsets.map(Math.abs)), meanAbs: offsets.reduce((sum, value) => sum + Math.abs(value), 0) / offsets.length, samples: offsets.slice(0, 8) } : null;
      rows.push(row);
    }
    return rows;
  }, { base: BASE, files: FILES });
  fs.mkdirSync("C:/Data/contention/compat", { recursive: true });
  fs.writeFileSync("C:/Data/contention/compat/report.json", JSON.stringify(report, null, 2));
  for (const row of report) console.log(JSON.stringify({ file: row.file, loaded: row.loaded, duration: row.duration, size: row.size, output: row.output, seek: row.seek }));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

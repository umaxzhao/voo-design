const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const BASE = "http://192.168.3.153:8765";
const CASES = [{ file: "number_60fps.mp4", fps: 60 }, { file: "number_24fps.mp4", fps: 24 }];
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const report = await page.evaluate(async ({ base, cases }) => {
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const rows = [];
    for (const { file, fps } of cases) {
      const video = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.preload = "auto"; v.src = `${base}/${file}`; v.onloadeddata = () => resolve(v); v.onerror = () => reject(new Error(`load ${file}`)); });
      const seek = (time) => new Promise((resolve) => {
        let settled = false;
        const finish = () => { if (settled) return; settled = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); };
        video.addEventListener("seeked", finish, { once: true });
        video.currentTime = Math.min(video.duration - 0.001, Math.max(0, time));
        setTimeout(finish, 1500);
      });
      const shot = createShot({ duration: video.duration, videoAsset: { url: `${base}/${file}`, duration: video.duration, width: 320, height: 180 }, inPoint: 1, outPoint: 1.5 });
      const movie = await assembleStoryboardMp4({
        shots: [shot], width: 320, height: 180, fps: 10,
        drawFrame: async (ctx, shot, localFrame, _g, info) => { await seek((shot.inPoint ?? 0) + localFrame / info.fps); ctx.drawImage(video, 0, 0, info.width, info.height); },
      });
      const output = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.muted = true; v.src = URL.createObjectURL(movie.blob); v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
      const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 180;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const samples = [];
      for (let local = 0; local < movie.frames; local += 1) {
        await new Promise((resolve) => { let settled = false; const finish = () => { if (settled) return; settled = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); }; output.addEventListener("seeked", finish, { once: true }); output.currentTime = (local + 0.5) / 10; setTimeout(finish, 1500); });
        ctx.drawImage(output, 0, 0, 320, 180);
        const [r, g, b] = ctx.getImageData(160, 90, 1, 1).data;
        const expected = Math.round((1 + local / 10) * fps);
        let best = expected; let distance = Infinity;
        for (let n = Math.max(0, expected - 6); n <= expected + 6; n += 1) {
          const d = (r - (n % 256)) ** 2 + (g - (Math.floor(n / 256) % 256)) ** 2 + (b - (Math.floor(n / 65536) % 256)) ** 2;
          if (d < distance) { distance = d; best = n; }
        }
        samples.push({ local, expected, decoded: best, offsetFrames: best - expected });
      }
      rows.push({ file, fps, size: [video.videoWidth, video.videoHeight], duration: video.duration, frames: movie.frames, samples, maxAbsOffsetFrames: Math.max(...samples.map((s) => Math.abs(s.offsetFrames))) });
    }
    return rows;
  }, { base: BASE, cases: CASES });
  fs.mkdirSync("C:/Data/contention/compat", { recursive: true });
  fs.writeFileSync("C:/Data/contention/compat/export-frame-all.json", JSON.stringify(report, null, 2));
  for (const row of report) console.log(JSON.stringify({ file: row.file, fps: row.fps, frames: row.frames, offsets: row.samples.map((s) => s.offsetFrames), maxAbsOffsetFrames: row.maxAbsOffsetFrames }));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

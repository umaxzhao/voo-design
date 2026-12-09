const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const BASE = "http://192.168.3.153:8765";
const CASES = [{ file: "number_gop2.mp4", fps: 30 }, { file: "number_60fps.mp4", fps: 60 }, { file: "number_24fps.mp4", fps: 24 }];
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const report = await page.evaluate(async ({ base, cases }) => {
    const out = [];
    for (const { file, fps } of cases) {
      const video = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.preload = "auto"; v.src = `${base}/${file}`; v.onloadeddata = () => resolve(v); v.onerror = () => reject(new Error(`load ${file}`)); });
      const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 180;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const seek = (time) => new Promise((resolve) => { let settled = false; const finish = () => { if (settled) return; settled = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); }; video.addEventListener("seeked", finish, { once: true }); video.currentTime = Math.min(video.duration - 0.001, time); setTimeout(finish, 1500); });
      const read = (expected) => {
        const [r, g, b] = ctx.getImageData(160, 90, 1, 1).data;
        let best = expected, distance = Infinity;
        for (let n = Math.max(0, expected - 5); n <= expected + 5; n += 1) {
          const d = (r - (n % 256)) ** 2 + (g - (Math.floor(n / 256) % 256)) ** 2 + (b - (Math.floor(n / 65536) % 256)) ** 2;
          if (d < distance) { distance = d; best = n; }
        }
        return { best, rgb: [r, g, b], distance };
      };
      const samples = [];
      for (const target of [0.5, 1, 2, 3, 4]) {
        await seek(target);
        ctx.drawImage(video, 0, 0, 320, 180);
        const expected = Math.round(target * fps);
        const decoded = read(expected);
        samples.push({ target, expected, decoded: decoded.best, rgb: decoded.rgb, offsetFrames: decoded.best - expected, offsetSeconds: (decoded.best - expected) / fps, currentTime: video.currentTime });
      }
      out.push({ file, fps, size: [video.videoWidth, video.videoHeight], duration: video.duration, samples, maxAbsOffsetFrames: Math.max(...samples.map((s) => Math.abs(s.offsetFrames))) });
    }
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const source = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.preload = "auto"; v.src = `${base}/number_gop2.mp4`; v.onloadeddata = () => resolve(v); v.onerror = reject; });
    const seekAny = (video, time) => new Promise((resolve) => { let settled = false; const finish = () => { if (settled) return; settled = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); }; video.addEventListener("seeked", finish, { once: true }); video.currentTime = Math.min(video.duration - 0.001, Math.max(0, time)); setTimeout(finish, 1500); });
    const shot = createShot({ duration: source.duration, videoAsset: { url: `${base}/number_gop2.mp4`, duration: source.duration, width: 320, height: 180 }, inPoint: 1, outPoint: 1.5 });
    const movie = await assembleStoryboardMp4({ shots: [shot], width: 320, height: 180, fps: 10, drawFrame: async (ctx, shot, localFrame, _g, info) => { await seekAny(source, (shot.inPoint ?? 0) + localFrame / info.fps); ctx.drawImage(source, 0, 0, info.width, info.height); } });
    const output = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.muted = true; v.src = URL.createObjectURL(movie.blob); v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const outCanvas = document.createElement("canvas"); outCanvas.width = 320; outCanvas.height = 180; const outCtx = outCanvas.getContext("2d", { willReadFrequently: true });
    const exportSamples = [];
    for (let local = 0; local < movie.frames; local += 1) {
      await seekAny(output, (local + 0.5) / 10);
      outCtx.drawImage(output, 0, 0, 320, 180);
      const [r, g, b] = outCtx.getImageData(160, 90, 1, 1).data;
      const expected = Math.round((1 + local / 10) * 30);
      let best = expected, distance = Infinity;
      for (let n = expected - 5; n <= expected + 5; n += 1) {
        const d = (r - (n % 256)) ** 2 + (g - (Math.floor(n / 256) % 256)) ** 2 + (b - (Math.floor(n / 65536) % 256)) ** 2;
        if (d < distance) { distance = d; best = n; }
      }
      exportSamples.push({ local, expected, decoded: best, offsetFrames: best - expected });
    }
    return { rows: out, exportCheck: { frames: movie.frames, duration: movie.duration, samples: exportSamples, maxAbsOffsetFrames: Math.max(...exportSamples.map((s) => Math.abs(s.offsetFrames))) } };
  }, { base: BASE, cases: CASES });
  fs.mkdirSync("C:/Data/contention/compat", { recursive: true });
  fs.writeFileSync("C:/Data/contention/compat/seek-multi.json", JSON.stringify(report, null, 2));
  for (const row of report.rows) console.log(JSON.stringify({ file: row.file, fps: row.fps, maxAbsOffsetFrames: row.maxAbsOffsetFrames, offsets: row.samples.map((s) => s.offsetFrames) }));
  console.log(JSON.stringify({ exportCheck: report.exportCheck }));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

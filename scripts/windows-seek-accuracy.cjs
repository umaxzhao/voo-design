const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const BASE = "http://192.168.3.153:8765";
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const report = await page.evaluate(async ({ base }) => {
    const loadImage = (url) => new Promise((resolve, reject) => { const image = new Image(); image.crossOrigin = "anonymous"; image.src = url; image.onload = () => resolve(image); image.onerror = reject; });
    const loadVideo = (url) => new Promise((resolve) => { const video = document.createElement("video"); video.crossOrigin = "anonymous"; video.muted = true; video.preload = "auto"; video.src = url; const done = () => { video.onloadedmetadata = null; resolve(video); }; video.onloadedmetadata = done; video.onerror = done; setTimeout(done, 8000); });
    const seek = (video, target) => new Promise((resolve) => {
      const wanted = Math.min(video.duration - 0.001, Math.max(0, target));
      let settled = false;
      const finish = () => { if (settled) return; settled = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); };
      video.addEventListener("seeked", finish, { once: true });
      video.currentTime = wanted;
      setTimeout(finish, 1200);
    });
    const pixels = (draw) => { const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 180; const ctx = canvas.getContext("2d", { willReadFrequently: true }); draw(ctx, canvas); return ctx.getImageData(0, 0, 320, 180).data; };
    const diff = (a, b) => { let sum = 0; let over = 0; for (let i = 0; i < a.length; i += 4) { const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); sum += d; if (d > 90) over += 1; } return { mean: sum / (a.length / 4) / 3, over, total: a.length / 4 }; };

    const rows = [];
    for (const file of ["mp4_h264.mp4", "long_gop.mp4"]) {
      const video = await loadVideo(`${base}/${file}`);
      const refs = new Map();
      for (const time of [0.5, 1.0]) {
        const image = await loadImage(`${base}/ref_${file.replace(/\.[^.]+$/, "")}_${time.toFixed(1)}.png`);
        const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 180;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(image, 0, 0, 320, 180);
        refs.set(time, ctx.getImageData(0, 0, 320, 180).data);
      }
      const measurements = [];
      for (const target of [0.5, 1.0]) {
        const candidates = [];
        for (const offset of [-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3]) {
          const at = target + offset;
          if (at < 0 || at > video.duration) continue;
          await seek(video, at);
          const drawn = pixels((ctx) => ctx.drawImage(video, 0, 0, 320, 180));
          candidates.push({ offset, ...diff(drawn, refs.get(target)) });
        }
        const best = [...candidates].sort((a, b) => a.mean - b.mean)[0];
        measurements.push({ target, bestOffset: best?.offset, bestMean: best?.mean, atZero: candidates.find((candidate) => candidate.offset === 0) });
      }
      rows.push({ file, width: video.videoWidth, height: video.videoHeight, duration: video.duration, measurements });
    }

    const hevc = await loadVideo(`${base}/mp4_hevc.mp4`);
    const hevcStates = [{ at: "loadedmetadata", width: hevc.videoWidth, height: hevc.videoHeight, readyState: hevc.readyState }];
    await new Promise((r) => setTimeout(r, 1500));
    hevcStates.push({ at: "after1500ms", width: hevc.videoWidth, height: hevc.videoHeight, readyState: hevc.readyState });
    await hevc.play().catch(() => {});
    await new Promise((r) => setTimeout(r, 1000));
    hevc.pause();
    hevcStates.push({ at: "afterPlay", width: hevc.videoWidth, height: hevc.videoHeight, readyState: hevc.readyState });
    let hevcPixel = null;
    try { const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 180; const ctx = canvas.getContext("2d"); ctx.drawImage(hevc, 0, 0, 320, 180); hevcPixel = [...ctx.getImageData(160, 90, 1, 1).data]; } catch (error) { hevcPixel = String(error); }
    return { rows, hevc: { states: hevcStates, pixel: hevcPixel } };
  }, { base: BASE });
  fs.mkdirSync("C:/Data/contention/compat", { recursive: true });
  fs.writeFileSync("C:/Data/contention/compat/seek-accuracy.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

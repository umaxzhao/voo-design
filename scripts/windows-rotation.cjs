const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const BASE = "http://192.168.3.153:8765";
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const report = await page.evaluate(async ({ base }) => {
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const url = `${base}/rotated3.mp4`;
    const video = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.preload = "auto"; v.src = url; v.onloadeddata = () => resolve(v); v.onerror = reject; });
    const seek = (time) => new Promise((resolve) => { let settled = false; const finish = () => { if (settled) return; settled = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); }; video.addEventListener("seeked", finish, { once: true }); video.currentTime = Math.min(video.duration - 0.001, time); setTimeout(finish, 1500); });
    await seek(1.1);
    const read = (source, width, height) => {
      const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(source, 0, 0, width, height);
      const data = ctx.getImageData(0, 0, width, height).data;
      // testsrc2 has a bright colour ramp: report the mean of each row band.
      const rows = [0.25, 0.5, 0.75].map((fraction) => {
        const y = Math.floor(height * fraction);
        let r = 0, g = 0, b = 0;
        for (let x = 0; x < width; x += 1) { const i = (y * width + x) * 4; r += data[i]; g += data[i + 1]; b += data[i + 2]; }
        return [Math.round(r / width), Math.round(g / width), Math.round(b / width)];
      });
      return { rows, meanAll: [0, 1, 2].map((channel) => { let sum = 0; for (let i = channel; i < data.length; i += 4) sum += data[i]; return Math.round(sum / (data.length / 4)); }) };
    };
    const live = { size: [video.videoWidth, video.videoHeight], pixels: read(video, 64, 64) };
    const shot = createShot({ duration: video.duration, videoAsset: { url, duration: video.duration, width: video.videoWidth, height: video.videoHeight }, inPoint: 1, outPoint: 1.2 });
    const movie = await assembleStoryboardMp4({ shots: [shot], width: 320, height: 180, fps: 10, drawFrame: async (ctx, shot, localFrame, _g, info) => { await seek((shot.inPoint ?? 0) + localFrame / info.fps); ctx.drawImage(video, 0, 0, info.width, info.height); } });
    const output = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.muted = true; v.src = URL.createObjectURL(movie.blob); v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    await new Promise((resolve) => { output.currentTime = 0.1; output.addEventListener("seeked", resolve, { once: true }); setTimeout(resolve, 1500); });
    return { live, exported: { size: [output.videoWidth, output.videoHeight], pixels: read(output, 320, 180) } };
  }, { base: BASE });
  fs.mkdirSync("C:/Data/contention/compat", { recursive: true });
  fs.writeFileSync("C:/Data/contention/compat/rotation.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

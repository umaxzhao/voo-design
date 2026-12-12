const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const http = require("http");
const CLIP = "C:/Data/ubot-ai-test/sample.mp4";
(async () => {
  const clipServer = http.createServer((req, res) => {
    const stat = fs.statSync(CLIP);
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || "");
    const type = "video/mp4";
    if (range) {
      const start = Number(range[1]); const end = range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
      res.writeHead(206, { "Content-Type": type, "Content-Length": end - start + 1, "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "*" });
      fs.createReadStream(CLIP, { start, end }).pipe(res); return;
    }
    res.writeHead(200, { "Content-Type": type, "Content-Length": stat.size, "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "*" });
    fs.createReadStream(CLIP).pipe(res);
  });
  await new Promise((r) => clipServer.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${clipServer.address().port}/clip.mp4`;
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const report = await page.evaluate(async ({ url }) => {
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const video = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.preload = "auto"; v.src = url; v.onloadeddata = () => resolve(v); v.onerror = reject; });
    const seek = (time) => new Promise((resolve) => { let settled = false; const finish = () => { if (settled) return; settled = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); }; video.addEventListener("seeked", finish, { once: true }); video.currentTime = Math.min(video.duration - 0.001, time); setTimeout(finish, 1500); });
    const shot = createShot({ duration: video.duration, videoAsset: { url, duration: video.duration, width: video.videoWidth, height: video.videoHeight }, inPoint: 0.2, outPoint: 2.2 });
    const rows = [];
    for (const codec of ["avc", "vp9"]) {
      const movie = await assembleStoryboardMp4({
        shots: [shot], width: 640, height: 360, fps: 24, videoCodec: codec,
        drawFrame: async (ctx, shot, localFrame, _g, info) => { await seek((shot.inPoint ?? 0) + localFrame / info.fps); ctx.drawImage(video, 0, 0, info.width, info.height); },
      });
      const bytes = new Uint8Array(await movie.blob.arrayBuffer());
      const output = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.muted = true; v.src = URL.createObjectURL(movie.blob); v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
      const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 180; const ctx = canvas.getContext("2d", { willReadFrequently: true });
      let psnrSum = 0; let count = 0;
      for (const t of [0.2, 0.5, 0.9]) {
        await seek(0.2 + t);
        const ref = document.createElement("canvas"); ref.width = 320; ref.height = 180; const rctx = ref.getContext("2d", { willReadFrequently: true }); rctx.drawImage(video, 0, 0, 320, 180);
        await new Promise((resolve) => { output.currentTime = t; output.addEventListener("seeked", resolve, { once: true }); setTimeout(resolve, 1500); });
        ctx.drawImage(output, 0, 0, 320, 180);
        const a = rctx.getImageData(0, 0, 320, 180).data; const b = ctx.getImageData(0, 0, 320, 180).data;
        let mse = 0; for (let i = 0; i < a.length; i += 1) { const d = a[i] - b[i]; mse += d * d; }
        mse /= a.length;
        psnrSum += mse === 0 ? 99 : 10 * Math.log10((255 * 255) / mse); count += 1;
      }
      rows.push({ codec, bytes: bytes.length, frames: movie.frames, duration: movie.duration, avgPsnr: Number((psnrSum / count).toFixed(2)) });
    }
    return rows;
  }, { url });
  fs.mkdirSync("C:/Data/contention/compat", { recursive: true });
  fs.writeFileSync("C:/Data/contention/compat/quality.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  clipServer.close();
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

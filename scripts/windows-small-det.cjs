const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const http = require("http");
const crypto = require("crypto");

const OUT = "C:/Data/contention";
const CLIP = "C:/Data/ubot-ai-test/sample.mp4";

(async () => {
  const clipServer = http.createServer((req, res) => {
    const stat = fs.statSync(CLIP);
    res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": stat.size, "Access-Control-Allow-Origin": "*" });
    fs.createReadStream(CLIP).pipe(res);
  });
  await new Promise((r) => clipServer.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${clipServer.address().port}/clip.mp4`;
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const evaluateStable = async (fn, arg) => {
    try { return await page.evaluate(fn, arg); }
    catch (error) { if (!/Execution context was destroyed/i.test(String(error))) throw error; await page.waitForTimeout(2500); return await page.evaluate(fn, arg); }
  };
  const result = await evaluateStable(async ({ url }) => {
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const video = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const fps = 30;
    const shot = createShot({ action: "A", duration: video.duration, videoAsset: { url, duration: video.duration, width: video.videoWidth, height: video.videoHeight }, inPoint: 0.2, outPoint: 2.2 });

    const seek = (target) => new Promise(async (resolve) => {
      const waitPresented = () => new Promise((done) => {
        if (typeof video.requestVideoFrameCallback === "function") video.requestVideoFrameCallback((_, meta) => done(meta.mediaTime));
        else requestAnimationFrame(() => done(video.currentTime));
      });
      video.currentTime = Math.min(video.duration - 0.001, Math.max(0, target));
      await new Promise((done) => { video.addEventListener("seeked", done, { once: true }); setTimeout(done, 1500); });
      const mediaTime = await waitPresented();
      resolve({ target, currentTime: video.currentTime, mediaTime });
    });

    const probe = document.createElement("canvas"); probe.width = 960; probe.height = 540;
    const pctx = probe.getContext("2d", { willReadFrequently: true });
    const recorded = [];
    const movie = await assembleStoryboardMp4({
      shots: [shot], width: 960, height: 540, fps,
      drawFrame: async (ctx, shot, localFrame, _g, info) => {
        const record = await seek((shot.inPoint ?? 0) + localFrame / fps);
        pctx.drawImage(video, 0, 0, 960, 540);
        const digest = await crypto.subtle.digest("SHA-256", pctx.getImageData(0, 0, 960, 540).data);
        recorded.push({ frame: localFrame, ...record, hash: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("") });
        ctx.drawImage(video, 0, 0, info.width, info.height);
      },
    });
    const bytes = new Uint8Array(await movie.blob.arrayBuffer());
    const mp4Hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
    return { frames: movie.frames, duration: movie.duration, mp4Hash, recorded };
  }, { url });
  fs.mkdirSync(`${OUT}/det-a`, { recursive: true });
  for (let i = 0; i < result.recorded.length; i += 10) {
    fs.writeFileSync(`${OUT}/det-a/segment-${String(i / 10).padStart(2, "0")}.json`, JSON.stringify({ frames: result.recorded.slice(i, i + 10) }, null, 2));
  }
  fs.writeFileSync(`${OUT}/det-a/summary.json`, JSON.stringify({ frames: result.frames, duration: result.duration, mp4Hash: result.mp4Hash }, null, 2));
  console.log(JSON.stringify({ frames: result.frames, duration: result.duration, mp4Hash: result.mp4Hash, segments: Math.ceil(result.recorded.length / 10) }));
  clipServer.close();
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const http = require("http");
const crypto = require("crypto");

const MODE = process.argv[2] || "capture";
const OUT = "C:/Data/contention";
const CLIPS = ["C:/Data/ubot-ai-test/sample.mp4"];
const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

(async () => {
  const clipServer = http.createServer((req, res) => {
    const file = CLIPS[0]; const stat = fs.statSync(file);
    res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": stat.size, "Access-Control-Allow-Origin": "*" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => clipServer.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${clipServer.address().port}/clip.mp4`;
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const evaluateStable = async (fn, arg) => {
    try { return await page.evaluate(fn, arg); }
    catch (error) { if (!/Execution context was destroyed/i.test(String(error))) throw error; await page.waitForTimeout(2500); return await page.evaluate(fn, arg); }
  };
  const report = await evaluateStable(async ({ url, mode }) => {
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const { renderStoryboardAudio } = await import("/src/canvas/storyboard/storyboard_audio.js");
    const video = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const shot = createShot({ action: "A", duration: video.duration, videoAsset: { url, duration: video.duration, width: video.videoWidth, height: video.videoHeight }, inPoint: 0.2, outPoint: 0.7, captionText: "第一镜\nA", captionSize: 100, volume: 0.8, state: "approved" });

    const seek = (target, exact) => new Promise(async (resolve) => {
      const waitPresented = () => new Promise((done) => {
        if (typeof video.requestVideoFrameCallback === "function") video.requestVideoFrameCallback((_, meta) => done(meta.mediaTime));
        else requestAnimationFrame(() => done(video.currentTime));
      });
      video.currentTime = Math.min(video.duration - 0.001, Math.max(0, target));
      await new Promise((done) => { video.addEventListener("seeked", done, { once: true }); setTimeout(done, 1500); });
      let mediaTime = await waitPresented();
      if (exact && Number.isFinite(mediaTime) && Math.abs(mediaTime - target) > 0.001) {
        video.currentTime = mediaTime;
        await new Promise((done) => { video.addEventListener("seeked", done, { once: true }); setTimeout(done, 1500); });
        mediaTime = await waitPresented();
      }
      resolve({ target, currentTime: video.currentTime, mediaTime });
    });

    const probe = document.createElement("canvas"); probe.width = 1280; probe.height = 720; const pctx = probe.getContext("2d", { willReadFrequently: true });
    const encode = async ({ exact = false, fast = false } = {}) => {
      const queue = []; const records = [];
      const started = performance.now();
      const movie = await assembleStoryboardMp4({
        shots: [fast ? { ...shot, outPoint: 2.0 } : shot], width: 1280, height: 720, fps: 24,
        onProgress: (_f, detail) => queue.push(detail?.encodeQueueSize ?? null),
        drawFrame: async (ctx, shot, localFrame, _g, info) => {
          if (fast) { ctx.fillStyle = `hsl(${localFrame * 9},80%,50%)`; ctx.fillRect(0, 0, info.width, info.height); return; }
          if (localFrame % 2 !== 0) return;
          const record = await seek((shot.inPoint ?? 0) + localFrame / info.fps, exact);
          pctx.drawImage(video, 0, 0, 1280, 720);
          const data = pctx.getImageData(0, 0, 1280, 720).data;
          const digest = await crypto.subtle.digest("SHA-256", data);
          records.push({ frame: localFrame, ...record, hash: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("") });
          ctx.drawImage(video, 0, 0, info.width, info.height);
        },
        renderAudio: (timeline) => renderStoryboardAudio({ entries: timeline, decode: async (context, source) => context.decodeAudioData(await (await fetch(source)).arrayBuffer()) }).then((mix) => mix.buffer),
      });
      const bytes = new Uint8Array(await movie.blob.arrayBuffer());
      return { ms: performance.now() - started, frames: movie.frames, hash: [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join(""), records, queue: queue.filter((v) => Number.isFinite(v)) };
    };

    if (mode === "fast") {
      const fast = await encode({ fast: true });
      const q = fast.queue;
      return { mode, samples: q.length, max: q.length ? Math.max(...q) : null, p95: q.length ? [...q].sort((a, b) => a - b)[Math.floor(q.length * 0.95)] : null, frames: fast.frames };
    }
    const first = await encode({ exact: mode === "exact" });
    const second = await encode({ exact: mode === "exact" });
    return {
      mode,
      firstMs: first.ms, secondMs: second.ms,
      hashesEqual: JSON.stringify(first.records.map((r) => r.hash)) === JSON.stringify(second.records.map((r) => r.hash)),
      mediaTimesEqual: JSON.stringify(first.records.map((r) => r.mediaTime)) === JSON.stringify(second.records.map((r) => r.mediaTime)),
      first: first.records, second: second.records,
      mp4HashEqual: first.hash === second.hash,
      frames: [first.frames, second.frames],
    };
  }, { url, mode: MODE });
  fs.writeFileSync(`${OUT}/focused-${MODE}.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ mode: report.mode, hashesEqual: report.hashesEqual, mediaTimesEqual: report.mediaTimesEqual, mp4HashEqual: report.mp4HashEqual, frames: report.frames, firstMs: report.firstMs, secondMs: report.secondMs, samples: report.samples, max: report.max, p95: report.p95 }));
  clipServer.close();
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

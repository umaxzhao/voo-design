const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const http = require("http");
const crypto = require("crypto");

const OUT = "C:/Data/contention";
const CLIPS = ["C:/Data/ubot-ai-test/sample.mp4", "C:/Data/deliverables/windows-storyboard-acceptance/r7/storyboard-agent.mp4"];
const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

(async () => {
  const clipServer = http.createServer((req, res) => {
    const index = Number(new URL(req.url, "http://x").searchParams.get("i") || 0);
    const file = CLIPS[index] || CLIPS[0];
    const stat = fs.statSync(file);
    res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": stat.size, "Access-Control-Allow-Origin": "*" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => clipServer.listen(0, "127.0.0.1", r));
  const urls = CLIPS.map((_, i) => `http://127.0.0.1:${clipServer.address().port}/clip.mp4?i=${i}`);
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const evaluateStable = async (fn, arg) => {
    try { return await page.evaluate(fn, arg); }
    catch (error) { if (!/Execution context was destroyed/i.test(String(error))) throw error; await page.waitForTimeout(2500); return await page.evaluate(fn, arg); }
  };
  const report = await evaluateStable(async ({ urls }) => {
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const { renderStoryboardAudio } = await import("/src/canvas/storyboard/storyboard_audio.js");
    const load = (url) => new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const video = await load(urls[0]);
    const shot = createShot({ action: "A", duration: video.duration, videoAsset: { url: urls[0], duration: video.duration, width: video.videoWidth, height: video.videoHeight }, inPoint: 0.2, outPoint: 0.7, captionText: "第一镜\nA", captionSize: 100, volume: 0.8, state: "approved" });

    const seek = (target, exact) => new Promise(async (resolve) => {
      const waitPresented = () => new Promise((done) => {
        if (typeof video.requestVideoFrameCallback === "function") video.requestVideoFrameCallback((_, meta) => done(meta.mediaTime));
        else requestAnimationFrame(() => done(video.currentTime));
      });
      const finish = (mediaTime) => resolve({ target, currentTime: video.currentTime, mediaTime });
      video.currentTime = Math.min(video.duration - 0.001, Math.max(0, target));
      await new Promise((done) => { video.addEventListener("seeked", done, { once: true }); setTimeout(done, 1500); });
      let mediaTime = await waitPresented();
      if (exact && Number.isFinite(mediaTime) && Math.abs(mediaTime - target) > 0.001) {
        video.currentTime = mediaTime;
        await new Promise((done) => { video.addEventListener("seeked", done, { once: true }); setTimeout(done, 1500); });
        mediaTime = await waitPresented();
      }
      finish(mediaTime);
    });

    const encode = async ({ paused = false, exact = false, fast = false } = {}) => {
      const queue = [];
      const records = [];
      const canvasProbe = document.createElement("canvas");
      canvasProbe.width = 1280; canvasProbe.height = 720;
      const probeCtx = canvasProbe.getContext("2d", { willReadFrequently: true });
      const started = performance.now();
      if (paused) window.__pauseWindow = { start: performance.now(), end: null };
      const movie = await assembleStoryboardMp4({
        shots: [fast ? { ...shot, outPoint: 2.7 } : shot], width: 1280, height: 720, fps: 24,
        isPaused: () => window.__paused === true,
        onProgress: (_f, detail) => queue.push(detail?.encodeQueueSize ?? null),
        drawFrame: async (ctx, _shot, localFrame, _g, info) => {
          if (fast) { ctx.fillStyle = `hsl(${localFrame * 9}, 80%, 50%)`; ctx.fillRect(0, 0, info.width, info.height); return; }
          const record = await seek((_shot.inPoint ?? 0) + localFrame / info.fps, exact);
          probeCtx.drawImage(video, 0, 0, 1280, 720);
          const data = probeCtx.getImageData(0, 0, 1280, 720).data;
          const digest = await crypto.subtle.digest("SHA-256", data);
          records.push({ frame: localFrame, ...record, hash: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("") });
          ctx.drawImage(video, 0, 0, info.width, info.height);
        },
        renderAudio: (timeline) => renderStoryboardAudio({ entries: timeline, decode: async (context, source) => context.decodeAudioData(await (await fetch(source)).arrayBuffer()) }).then((mix) => mix.buffer),
      });
      if (paused) window.__pauseWindow.end = performance.now();
      const bytes = new Uint8Array(await movie.blob.arrayBuffer());
      let binary = ""; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return { ms: performance.now() - started, frames: movie.frames, duration: movie.duration, hash: [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join(""), records, queue, pauseWindow: window.__pauseWindow, base64: btoa(binary) };
    };

    window.__paused = false;
    const clean1 = await encode();
    window.__paused = false; window.__pauseWindow = null;
    const pausedPromise = encode({ paused: true });
    await new Promise((r) => setTimeout(r, 800));
    window.__paused = true;
    await new Promise((r) => setTimeout(r, 2500));
    window.__paused = false;
    const paused = await pausedPromise;
    const clean2 = await encode();
    const exact1 = await encode({ exact: true });
    const exact2 = await encode({ exact: true });
    const fast = await encode({ fast: true });
    const q = fast.queue.filter((v) => Number.isFinite(v));
    return {
      clean: [clean1, clean2].map((m) => ({ ms: m.ms, hash: m.hash, frames: m.frames, duration: m.duration })),
      paused: { ms: paused.ms, hash: paused.hash, frames: paused.frames, duration: paused.duration, pauseWindow: paused.pauseWindow, pauseDuration: (paused.pauseWindow?.end ?? 0) - (paused.pauseWindow?.start ?? 0), deltaVsClean: paused.ms - (clean1.ms + clean2.ms) / 2 },
      mediaTimes: [clean1.records.map((r) => r.mediaTime), clean2.records.map((r) => r.mediaTime)],
      fullResEqual: JSON.stringify(clean1.records.map((r) => r.hash)) === JSON.stringify(clean2.records.map((r) => r.hash)),
      exactEqual: JSON.stringify(exact1.records.map((r) => r.hash)) === JSON.stringify(exact2.records.map((r) => r.hash)),
      exactMediaTimes: [exact1.records.map((r) => r.mediaTime), exact2.records.map((r) => r.mediaTime)],
      fastQueue: { samples: q.length, max: q.length ? Math.max(...q) : null, p95: q.length ? [...q].sort((a, b) => a - b)[Math.floor(q.length * 0.95)] : null },
      fast,
    };
  }, { urls });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(`${OUT}/focused-report.json`, JSON.stringify(report, null, 2));
  fs.writeFileSync(`${OUT}/focused-fast.mp4`, Buffer.from(report.fast.base64, "base64"));
  delete report.fast.base64;
  console.log(JSON.stringify({
    clean: report.clean,
    paused: report.paused,
    fullResEqual: report.fullResEqual,
    exactEqual: report.exactEqual,
    mediaTimes: report.mediaTimes,
    exactMediaTimes: report.exactMediaTimes,
    fastQueue: report.fastQueue,
  }, null, 2));
  clipServer.close();
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

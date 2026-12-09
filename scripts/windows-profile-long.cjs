const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const http = require("http");
const CLIPS = ["C:/Data/ubot-ai-test/sample.mp4", "C:/Data/deliverables/windows-storyboard-acceptance/r7/storyboard-agent.mp4"];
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
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const evaluateStable = async (fn, arg) => {
    try { return await page.evaluate(fn, arg); }
    catch (error) { if (!/Execution context was destroyed/i.test(String(error))) throw error; await page.waitForTimeout(2500); return await page.evaluate(fn, arg); }
  };
  const result = await evaluateStable(async ({ urls }) => {
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const load = (url) => new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const [a, b] = await Promise.all(urls.map(load));
    const videos = new Map();
    const shots = Array.from({ length: 25 }, (_, index) => {
      const source = index % 2 === 0 ? a : b;
      const shot = createShot({ duration: source.duration, videoAsset: { url: urls[index % 2], duration: source.duration }, inPoint: 0.2, outPoint: 1.4, ...(index > 0 ? { transitionIn: "dissolve", transitionDuration: 0.2 } : {}) });
      videos.set(shot.id, source);
      return shot;
    });
    const timings = [];
    const seek = (video, time) => new Promise((resolve) => {
      const target = Math.min(video.duration - 0.001, Math.max(0, time));
      const started = performance.now();
      if (Math.abs(video.currentTime - target) < 0.001) { timings.push({ skipped: true, ms: 0 }); return resolve(); }
      let settled = false; let timer = 0;
      const done = () => { if (settled) return; settled = true; clearTimeout(timer); video.removeEventListener("seeked", onSeeked); timings.push({ skipped: false, ms: performance.now() - started }); resolve(); };
      const onSeeked = () => { if (typeof video.requestVideoFrameCallback === "function") { video.requestVideoFrameCallback(() => done()); setTimeout(done, 500); } else requestAnimationFrame(() => done()); };
      video.addEventListener("seeked", onSeeked, { once: true });
      video.currentTime = target;
      timer = setTimeout(done, 1200);
    });
    const drawTimes = [];
    const probe = document.createElement("canvas"); probe.width = 320; probe.height = 180; const pctx = probe.getContext("2d", { willReadFrequently: true });
    const started = performance.now();
    const movie = await assembleStoryboardMp4({
      shots, width: 320, height: 180, fps: 10,
      drawFrame: async (ctx, shot, localFrame, _g, info) => {
        const drawStart = performance.now();
        await seek(videos.get(shot.id), (shot.inPoint ?? 0) + localFrame / info.fps);
        ctx.drawImage(videos.get(shot.id), 0, 0, info.width, info.height);
        pctx.drawImage(videos.get(shot.id), 0, 0, 320, 180);
        pctx.getImageData(0, 0, 1, 1);
        drawTimes.push(performance.now() - drawStart);
      },
    });
    const total = performance.now() - started;
    const seeks = timings.filter((entry) => !entry.skipped);
    const sorted = (values) => [...values].sort((x, y) => x - y);
    const p = (values, q) => values.length ? sorted(values)[Math.min(values.length - 1, Math.floor(values.length * q))] : 0;
    return {
      totalMs: total, movieMs: total, frames: movie.frames,
      seek: { count: seeks.length, skipped: timings.length - seeks.length, totalMs: seeks.reduce((sum, entry) => sum + entry.ms, 0), p50: p(seeks.map((e) => e.ms), 0.5), p95: p(seeks.map((e) => e.ms), 0.95), max: Math.max(0, ...seeks.map((e) => e.ms)) },
      draw: { count: drawTimes.length, p50: p(drawTimes, 0.5), p95: p(drawTimes, 0.95), max: Math.max(...drawTimes) },
    };
  }, { urls });
  fs.mkdirSync("C:/Data/contention/profile", { recursive: true });
  fs.writeFileSync("C:/Data/contention/profile/long-export.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  clipServer.close();
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

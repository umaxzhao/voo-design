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
    const shot = createShot({ duration: video.duration, videoAsset: { url, duration: video.duration, width: video.videoWidth, height: video.videoHeight }, inPoint: 0, outPoint: 30 });
    const seek = (time) => new Promise((resolve) => { let settled = false; const finish = () => { if (settled) return; settled = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); }; video.addEventListener("seeked", finish, { once: true }); video.currentTime = Math.min(video.duration - 0.001, time); setTimeout(finish, 1500); });
    const memory = [];
    const longTasks = [];
    const observer = new PerformanceObserver((list) => { for (const entry of list.getEntries()) longTasks.push(entry.duration); });
    observer.observe({ type: "longtask" });
    const started = performance.now();
    const movie = await assembleStoryboardMp4({
      shots: [shot], width: 320, height: 180, fps: 10,
      drawFrame: async (ctx, shot, localFrame, _g, info) => { await seek((shot.inPoint ?? 0) + localFrame / info.fps); ctx.drawImage(video, 0, 0, info.width, info.height); if (performance.memory) memory.push(performance.memory.usedJSHeapSize); },
      renderAudio: async (timeline) => {
        const total = Math.max(...timeline.map((entry) => entry.start + entry.duration));
        const context = new OfflineAudioContext(2, Math.ceil(total * 48000), 48000);
        const osc = context.createOscillator(); const gain = context.createGain(); gain.gain.value = 0.15; osc.frequency.value = 440; osc.connect(gain).connect(context.destination); osc.start(0); osc.stop(total);
        return context.startRendering();
      },
    });
    const ms = performance.now() - started;
    observer.disconnect();
    let audioDuration = null;
    try { audioDuration = (await new OfflineAudioContext(2, 48000, 48000).decodeAudioData(await movie.blob.arrayBuffer())).duration; } catch {}
    return { ms: Math.round(ms), frames: movie.frames, duration: movie.duration, audioDuration, memoryMaxMb: memory.length ? Math.max(...memory) / 1048576 : null, longTasks: { count: longTasks.length, max: longTasks.length ? Math.max(...longTasks) : 0, total: longTasks.reduce((a, b) => a + b, 0) } };
  }, { url });
  fs.mkdirSync("C:/Data/contention/compat", { recursive: true });
  fs.writeFileSync("C:/Data/contention/compat/long60.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  clipServer.close();
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

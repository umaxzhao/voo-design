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
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const evaluateStable = async (fn, arg) => {
    try { return await page.evaluate(fn, arg); }
    catch (error) { if (!/Execution context was destroyed/i.test(String(error))) throw error; await page.waitForTimeout(2500); return await page.evaluate(fn, arg); }
  };
  const result = await evaluateStable(async ({ urls }) => {
    const { assembleStoryboardMp4, planStoryboardSegments } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const load = (url) => new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const [a, b] = await Promise.all(urls.map(load));
    const videos = new Map();
    const shots = Array.from({ length: 10 }, (_, index) => {
      const source = index % 2 === 0 ? a : b;
      const shot = createShot({ duration: source.duration, videoAsset: { url: urls[index % 2], duration: source.duration }, inPoint: 0.2, outPoint: 1.4, captionText: `镜头 ${index + 1}`, captionSize: 80, ...(index > 0 ? { transitionIn: "dissolve", transitionDuration: 0.2 } : {}) });
      videos.set(shot.id, source);
      return shot;
    });
    const { SEEK_PRESENT_FALLBACK_MS } = await import("/src/canvas/components/editor_contextual_taskbar.jsx");
    const seek = (video, time) => new Promise((resolve) => {
      const target = Math.min(video.duration - 0.001, Math.max(0, time));
      if (Math.abs(video.currentTime - target) < 0.001) return resolve();
      let settled = false; let timer = 0;
      const done = () => { if (settled) return; settled = true; clearTimeout(timer); video.removeEventListener("seeked", onSeeked); resolve(); };
      const onSeeked = () => { if (typeof video.requestVideoFrameCallback === "function" && video.__vooPresentsFrames !== false) { let presented = false; video.requestVideoFrameCallback(() => { presented = true; video.__vooPresentsFrames = true; done(); }); setTimeout(() => { if (!presented) { video.__vooPresentsFrames = false; done(); } }, SEEK_PRESENT_FALLBACK_MS); } else requestAnimationFrame(() => done()); };
      video.addEventListener("seeked", onSeeked, { once: true });
      video.currentTime = target;
      timer = setTimeout(done, 800);
    });
    const memory = [];
    const longTasks = [];
    const phases = [];
    const NativeVideoFrame = window.VideoFrame;
    window.VideoFrame = new Proxy(NativeVideoFrame, { construct(target, args) { const at = performance.now(); const frame = new target(...args); phases.push({ phase: "videoFrame", at, dur: performance.now() - at }); return frame; } });
    const nativeEncode = VideoEncoder.prototype.encode;
    VideoEncoder.prototype.encode = function (...args) { const at = performance.now(); const out = nativeEncode.apply(this, args); phases.push({ phase: "encode", at, dur: performance.now() - at }); return out; };
    const observer = new PerformanceObserver((list) => { for (const entry of list.getEntries()) longTasks.push({ at: entry.startTime, duration: entry.duration }); });
    observer.observe({ type: "longtask" });
    const started = performance.now();
    const movie = await assembleStoryboardMp4({
      shots, width: 1920, height: 1080, fps: 24,
      drawFrame: async (ctx, shot, localFrame, _g, info) => {
        const seekAt = performance.now();
        await seek(videos.get(shot.id), (shot.inPoint ?? 0) + localFrame / info.fps);
        phases.push({ phase: "seek", at: seekAt, dur: performance.now() - seekAt });
        const drawAt = performance.now();
        ctx.drawImage(videos.get(shot.id), 0, 0, info.width, info.height);
        phases.push({ phase: "draw", at: drawAt, dur: performance.now() - drawAt });
        if (performance.memory) memory.push(performance.memory.usedJSHeapSize);
      },
    });
    const total = performance.now() - started;
    observer.disconnect();
    const plan = planStoryboardSegments(shots, 24);
    return {
      totalMs: total, frames: movie.frames, expectedFrames: plan.totalFrames, droppedFrames: plan.totalFrames - movie.frames, duration: movie.duration, fps: 24, size: [1920, 1080],
      memoryMaxMb: memory.length ? Math.max(...memory) / 1048576 : null,
      longTasks: {
        count: longTasks.length,
        max: longTasks.length ? Math.max(...longTasks.map((entry) => entry.duration)) : 0,
        total: longTasks.reduce((sum, entry) => sum + entry.duration, 0),
        overlap: longTasks.slice(0, 5).map((task) => {
          const overlapping = phases.filter((entry) => entry.at < task.at + task.duration && entry.at + entry.dur > task.at);
          const byPhase = {};
          for (const entry of overlapping) byPhase[entry.phase] = (byPhase[entry.phase] ?? 0) + entry.dur;
          return { at: task.at, duration: task.duration, byPhase };
        }),
      },
      phases: Object.fromEntries([...new Set(phases.map((entry) => entry.phase))].map((name) => {
        const values = phases.filter((entry) => entry.phase === name).map((entry) => entry.dur);
        return [name, { count: values.length, max: Math.max(...values), total: values.reduce((a, b) => a + b, 0) }];
      })),
    };
  }, { urls });
  fs.mkdirSync("C:/Data/contention/profile", { recursive: true });
  fs.writeFileSync("C:/Data/contention/profile/hires-1080p.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  clipServer.close();
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

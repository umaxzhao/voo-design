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
    const { renderStoryboardAudio } = await import("/src/canvas/storyboard/storyboard_audio.js");
    const { buildStoryboardSrt } = await import("/src/canvas/storyboard/storyboard_srt.js");
    const { drawCaption } = await import("/src/canvas/storyboard/storyboard_caption.js");
    const load = (url) => new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const [a, b] = await Promise.all(urls.map(load));
    const videos = new Map();
    const makeShot = (index, extra = {}) => {
      const source = index % 2 === 0 ? a : b;
      const shot = createShot({ action: `shot-${index}`, duration: source.duration, videoAsset: { url: urls[index % 2], duration: source.duration, width: source.videoWidth, height: source.videoHeight }, inPoint: 0.2, outPoint: 0.2 + 1.2, captionText: index % 3 === 0 ? `字幕 ${index + 1}` : "", captionSize: 80, volume: index === 2 ? 0 : 0.7, ...extra });
      videos.set(shot.id, source);
      return shot;
    };
    const seek = (video, time) => new Promise((resolve) => {
      const target = Math.min(video.duration - 0.001, Math.max(0, time));
      if (Math.abs(video.currentTime - target) < 0.001) return resolve();
      let settled = false; let timer = 0;
      const done = () => { if (settled) return; settled = true; clearTimeout(timer); video.removeEventListener("seeked", onSeeked); resolve(); };
      const onSeeked = () => { if (typeof video.requestVideoFrameCallback === "function") { video.requestVideoFrameCallback(() => done()); setTimeout(done, 500); } else requestAnimationFrame(() => done()); };
      video.addEventListener("seeked", onSeeked, { once: true });
      video.currentTime = target;
      timer = setTimeout(done, 1200);
    });
    const renderAudio = (timeline) => renderStoryboardAudio({ entries: timeline, decode: async (context, source) => context.decodeAudioData(await (await fetch(source)).arrayBuffer()) }).then((mix) => mix.buffer);
    const run = async (shots, options = {}) => {
      const longTasks = [];
      const observer = new PerformanceObserver((list) => { for (const entry of list.getEntries()) longTasks.push(entry.duration); });
      observer.observe({ type: "longtask" });
      const memory = [];
      const started = performance.now();
      let movie = null, error = null;
      try {
        movie = await assembleStoryboardMp4({
          shots, width: 320, height: 180, fps: 10, ...options,
          renderAudio: options.renderAudio === null ? undefined : renderAudio,
          drawFrame: async (ctx, shot, localFrame, _g, info) => {
            const source = videos.get(shot.id);
            if (source) await seek(source, (shot.inPoint ?? 0) + localFrame / info.fps);
            ctx.drawImage(source ?? document.createElement("canvas"), 0, 0, info.width, info.height);
            drawCaption(ctx, shot, info.width, info.height);
            if (performance.memory) memory.push(performance.memory.usedJSHeapSize);
          },
        });
      } catch (caught) { error = { code: caught.code ?? null, message: String(caught.message ?? caught) }; }
      observer.disconnect();
      return { ms: Math.round(performance.now() - started), frames: movie?.frames ?? null, duration: movie?.duration ?? null, error, longTasks: { count: longTasks.length, max: longTasks.length ? Math.max(...longTasks) : 0, total: longTasks.reduce((sum, value) => sum + value, 0) }, memory: memory.length ? { samples: memory.length, maxMb: Math.round(Math.max(...memory) / 1e5) / 10 } : null };
    };

    // 1) 30s+ export: 25 shots x 1.2s with dissolves.
    const many = Array.from({ length: 25 }, (_, index) => makeShot(index, index > 0 ? { transitionIn: "dissolve", transitionDuration: 0.2 } : {}));
    const long = await run(many);

    // 2) Edge cases.
    const silent = await run([makeShot(0, { volume: 0 }), makeShot(1, { volume: 0 })]);
    const empty = await run([]);
    const audioOnly = await run([makeShot(0, { outPoint: 0.2 + 0.5 })]);

    // 3) Unsupported codec.
    const unsupported = await run([makeShot(0)], { videoCodec: "vp9" });

    // 4) SRT vs video frame times at the dissolve.
    const captionShots = [makeShot(0), makeShot(1, { transitionIn: "dissolve", transitionDuration: 0.2 })];
    const srtMovie = await run(captionShots);
    const srt = buildStoryboardSrt(captionShots, { fps: 10 });
    const parse = (text) => [...text.matchAll(/(\d\d):(\d\d):(\d\d),(\d\d\d) --> (\d\d):(\d\d):(\d\d),(\d\d\d)/g)].map((m) => [m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]].map(Number)).map(([h1, m1, s1, ms1, h2, m2, s2, ms2]) => ({ start: h1 * 3600 + m1 * 60 + s1 + ms1 / 1000, end: h2 * 3600 + m2 * 60 + s2 + ms2 / 1000 }));
    return { long, silent, empty, audioOnly, unsupported, srt: { movie: srtMovie, text: srt, cues: parse(srt) } };
  }, { urls });
  fs.mkdirSync("C:/Data/contention/bounds", { recursive: true });
  fs.writeFileSync("C:/Data/contention/bounds/report.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  clipServer.close();
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

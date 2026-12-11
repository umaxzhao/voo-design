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
    const load = (url) => new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const [a, b] = await Promise.all(urls.map(load));
    const shots = [
      createShot({ action: "A", duration: a.duration, videoAsset: { url: urls[0], duration: a.duration, width: a.videoWidth, height: a.videoHeight }, inPoint: 0.2, outPoint: 1.0, captionText: "第一镜", captionSize: 90, volume: 0.8 }),
      createShot({ action: "B", duration: b.duration, videoAsset: { url: urls[1], duration: b.duration, width: b.videoWidth, height: b.videoHeight }, inPoint: 0.2, outPoint: 1.0, captionText: "第二镜", captionSize: 90, transitionIn: "dissolve", transitionDuration: 0.2, volume: 0.5 }),
    ];
    const videos = new Map([[shots[0].id, a], [shots[1].id, b]]);
    const seek = (video, time) => new Promise((resolve) => {
      const target = Math.min(video.duration - 0.001, Math.max(0, time));
      if (Math.abs(video.currentTime - target) < 0.001) return resolve();
      let settled = false; let timer = 0;
      const done = () => { if (settled) return; settled = true; clearTimeout(timer); video.removeEventListener("seeked", onSeeked); resolve(); };
      const onSeeked = () => {
        if (typeof video.requestVideoFrameCallback === "function") { video.requestVideoFrameCallback(() => done()); setTimeout(done, 500); }
        else requestAnimationFrame(() => done());
      };
      video.addEventListener("seeked", onSeeked, { once: true });
      video.currentTime = target;
      timer = setTimeout(done, 1200);
    });
    const renderAudio = (timeline) => renderStoryboardAudio({ entries: timeline, decode: async (context, source) => context.decodeAudioData(await (await fetch(source)).arrayBuffer()) }).then((mix) => mix.buffer);
    const run = async ({ signal, cache = new Map(), failFrame = -1 } = {}) => {
      let frameSeen = 0;
      return assembleStoryboardMp4({
        shots, width: 320, height: 180, fps: 10, encodedCache: cache, signal, renderAudio,
        drawFrame: async (ctx, shot, localFrame, _g, info) => {
          frameSeen += 1;
          if (frameSeen === failFrame) throw new Error("injected frame failure");
          await seek(videos.get(shot.id), (shot.inPoint ?? 0) + localFrame / info.fps);
          ctx.drawImage(videos.get(shot.id), 0, 0, info.width, info.height);
        },
      });
    };

    // 1. Cancel mid-export.
    const cache = new Map();
    const controller = new AbortController();
    const progress = [];
    let aborted = false;
    const cancelResult = await run({ signal: controller.signal, cache }).then(() => null).catch((error) => error.name);
    // Abort after a short delay while it runs.
    const cancelPromise = run({ signal: controller.signal, cache }).then(() => null).catch((error) => error.name);
    setTimeout(() => { aborted = true; controller.abort(); }, 400);
    const cancelReason = await cancelPromise;
    const cacheAfterCancel = cache.size;

    // 2. Retry after cancel and after an injected failure.
    const retryAfterCancel = await run({ cache }).then((movie) => ({ ok: true, frames: movie.frames })).catch((error) => ({ ok: false, error: String(error) }));
    const failed = await run({ failFrame: 5 }).then(() => ({ ok: true })).catch((error) => ({ ok: false, error: String(error) }));
    const retryAfterFailure = await run({}).then((movie) => ({ ok: true, frames: movie.frames })).catch((error) => ({ ok: false, error: String(error) }));

    // 3. Progress monotonicity on a clean run.
    const fractions = [];
    const progressRun = await assembleStoryboardMp4({
      shots, width: 320, height: 180, fps: 10,
      onProgress: (fraction) => fractions.push(fraction),
      renderAudio,
      drawFrame: async (ctx, shot, localFrame, _g, info) => { await seek(videos.get(shot.id), (shot.inPoint ?? 0) + localFrame / info.fps); ctx.drawImage(videos.get(shot.id), 0, 0, info.width, info.height); },
    });
    const monotonic = fractions.every((value, index) => index === 0 || value >= fractions[index - 1]);
    const finalFraction = fractions.at(-1);
    const expectedDuration = (() => { const total = shots.reduce((sum, shot) => sum + (shot.outPoint - shot.inPoint), 0); return total - 0.2; })();

    // 4. Complex document export and compare.
    const bytes = new Uint8Array(await progressRun.blob.arrayBuffer());
    let binary = ""; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return {
      cancel: { reason: cancelReason, cacheAfterCancel, retryAfterCancel },
      failure: { failed, retryAfterFailure },
      progress: { samples: fractions.length, monotonic, finalFraction, expectedDuration, duration: progressRun.duration, frames: progressRun.frames },
      complexBase64: btoa(binary),
      srt: progressRun.srt ?? null,
    };
  }, { urls });
  fs.mkdirSync("C:/Data/contention/robustness", { recursive: true });
  fs.writeFileSync("C:/Data/contention/robustness/complex.mp4", Buffer.from(result.complexBase64, "base64"));
  if (result.srt) fs.writeFileSync("C:/Data/contention/robustness/complex.srt", result.srt);
  delete result.complexBase64;
  fs.writeFileSync("C:/Data/contention/robustness/report.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  clipServer.close();
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

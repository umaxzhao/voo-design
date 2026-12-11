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
    const { buildStoryboardSrt } = await import("/src/canvas/storyboard/storyboard_srt.js");
    const load = (url) => new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const [a, b] = await Promise.all(urls.map(load));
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
    const shots = [
      createShot({ duration: a.duration, videoAsset: { url: urls[0], duration: a.duration }, inPoint: 0.2, outPoint: 1.4, captionText: "第一镜" }),
      createShot({ duration: b.duration, videoAsset: { url: urls[1], duration: b.duration }, inPoint: 0.2, outPoint: 1.4, captionText: "第二镜", transitionIn: "dissolve", transitionDuration: 0.2 }),
    ];
    const videos = new Map([[shots[0].id, a], [shots[1].id, b]]);
    const srt = buildStoryboardSrt(shots, { fps: 10 });
    const cues = [...srt.matchAll(/(\d\d:\d\d:\d\d,\d\d\d) --> (\d\d:\d\d:\d\d,\d\d\d)\n([^\n]+)/g)].map((m) => ({ start: m[1], end: m[2], text: m[3] }));

    const Native = window.VideoEncoder;
    window.VideoEncoder = undefined;
    let unsupported = null;
    try {
      await assembleStoryboardMp4({ shots: [shots[0]], width: 320, height: 180, fps: 10, drawFrame: async () => {} });
    } catch (error) { unsupported = { code: error.code ?? null, message: String(error.message ?? error) }; }
    window.VideoEncoder = Native;

    const movie = await assembleStoryboardMp4({
      shots, width: 320, height: 180, fps: 10,
      drawFrame: async (ctx, shot, localFrame, _g, info) => { await seek(videos.get(shot.id), (shot.inPoint ?? 0) + localFrame / info.fps); ctx.drawImage(videos.get(shot.id), 0, 0, info.width, info.height); },
    });
    return { srt, cues, unsupported, movie: { frames: movie.frames, duration: movie.duration } };
  }, { urls });
  fs.writeFileSync("C:/Data/contention/bounds/report2.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  clipServer.close();
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

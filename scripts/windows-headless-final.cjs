const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const http = require("http");
const crypto = require("crypto");

const OUT = "C:/Data/contention";
const TOKEN = fs.readFileSync("C:/Users/umaxz/.voo-local-engine/auth-token", "utf8").trim();
const CLIPS = ["C:/Data/ubot-ai-test/sample.mp4", "C:/Data/deliverables/windows-storyboard-acceptance/r7/storyboard-agent.mp4"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

function percentiles(values, ps) {
  if (!values.length) return { count: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const out = { count: sorted.length, avg: sorted.reduce((a, b) => a + b, 0) / sorted.length, max: sorted.at(-1) };
  for (const p of ps) out[`p${p}`] = sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))];
  return out;
}

async function aiRequest(tag = "qwen") {
  const started = Date.now();
  const res = await fetch("http://127.0.0.1:1234/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ model: "qwen4-35b-a3b-iq4xs", messages: [{ role: "user", content: "写一段 300 字的中文设计评论，讨论海报排版。" }], max_tokens: 300, temperature: 0.2 }),
  });
  const body = await res.text();
  return { tag, ok: res.ok, status: res.status, ms: Date.now() - started, chars: body.length };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const report = { startedAt: new Date().toISOString(), shots: 0, playback: "storyboard shot videos", ordinaryMotionSubstitute: false };
  const clipServer = http.createServer((req, res) => {
    const index = Number(new URL(req.url, "http://x").searchParams.get("i") || 0);
    const file = CLIPS[index] || CLIPS[0];
    const stat = fs.statSync(file);
    res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": stat.size, "Access-Control-Allow-Origin": "*" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => clipServer.listen(0, "127.0.0.1", resolve));
  const port = clipServer.address().port;
  const urls = CLIPS.map((_, index) => `http://127.0.0.1:${port}/clip.mp4?i=${index}`);

  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const cdp = await page.context().newCDPSession(page);

  const evaluateStable = async (fn, arg) => {
    try { return await page.evaluate(fn, arg); }
    catch (error) {
      if (!/Execution context was destroyed/i.test(String(error))) throw error;
      await page.waitForTimeout(2500);
      return await page.evaluate(fn, arg);
    }
  };
  const setup = await evaluateStable(async ({ urls }) => {
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const { buildStoryboardSrt } = await import("/src/canvas/storyboard/storyboard_srt.js");
    const { renderStoryboardAudio } = await import("/src/canvas/storyboard/storyboard_audio.js");
    const { drawCaption } = await import("/src/canvas/storyboard/storyboard_caption.js");
    window.__h = { assembleStoryboardMp4, createShot, buildStoryboardSrt, renderStoryboardAudio, drawCaption };
    const load = (url) => new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const a = await load(urls[0]);
    const b = await load(urls[1]);
    window.__h.videos = { a, b };
    window.__h.shots = [
      createShot({ action: "A", duration: a.duration, videoAsset: { url: urls[0], duration: a.duration, width: a.videoWidth, height: a.videoHeight }, inPoint: 0.2, outPoint: 1.2, captionText: "第一镜\nA", captionSize: 100, volume: 0.8, fadeIn: 0.1, state: "approved", assetHash: "ha" }),
      createShot({ action: "B", duration: b.duration, videoAsset: { url: urls[1], duration: b.duration, width: b.videoWidth, height: b.videoHeight }, inPoint: 0.2, outPoint: 1.2, captionText: "第二镜\nB", captionSize: 100, transitionIn: "dissolve", transitionDuration: 0.2, subtitleIn: 0.05, subtitleOut: 0.5, volume: 0.4, fadeOut: 0.2, state: "approved", assetHash: "hb" }),
    ];
    return { durations: [a.duration, b.duration], sizes: [[a.videoWidth, a.videoHeight], [b.videoWidth, b.videoHeight]] };
  }, { urls });
  await page.waitForTimeout(1000);
  await page.waitForFunction(() => Boolean(window.__h));
  report.setup = setup;
  report.shots = 2;

  await page.evaluate(() => {
    window.__frames = [];
    window.__enc = [];
    window.__memory = [];
    let last = performance.now();
    const tick = (now) => {
      window.__frames.push(now - last);
      last = now;
      if (performance.memory) window.__memory.push(performance.memory.usedJSHeapSize);
      window.__raf = requestAnimationFrame(tick);
    };
    window.__raf = requestAnimationFrame(tick);
    const Native = window.VideoEncoder;
    window.VideoEncoder = new Proxy(Native, {
      construct(target, args) {
        const encoder = new target(...args);
        const timer = setInterval(() => window.__enc.push(encoder.encodeQueueSize), 50);
        const close = encoder.close.bind(encoder);
        encoder.close = () => { clearInterval(timer); close(); };
        return encoder;
      },
    });
  });

  // Real Storyboard shot playback while exporting.
  await page.evaluate(async () => {
    for (const video of Object.values(window.__h.videos)) {
      video.currentTime = 0;
      await video.play().catch(() => {});
    }
  });

  const queueSamples = [];
  const queuePoll = setInterval(async () => {
    try {
      const res = await fetch("http://127.0.0.1:1234/queue", { headers: { Authorization: `Bearer ${TOKEN}` } });
      queueSamples.push({ at: Date.now(), status: res.status, body: (await res.text()).slice(0, 400) });
    } catch (error) {
      queueSamples.push({ at: Date.now(), error: String(error) });
    }
  }, 250);
  const ai = Promise.all([aiRequest("qwen-a"), aiRequest("qwen-b")]);

  const encode = ({ videoCodec = "avc" } = {}) => page.evaluate(async ({ videoCodec }) => {
    const { assembleStoryboardMp4, buildStoryboardSrt, renderStoryboardAudio, drawCaption } = window.__h;
    const videos = window.__h.videos;
    const shots = window.__h.shots;
    const seek = (video, time) => new Promise((resolve) => {
      const target = Math.min(video.duration - 0.001, Math.max(0, time));
      if (Math.abs(video.currentTime - target) < 0.001) return resolve();
      let settled = false; let timer = 0;
      const done = () => { if (settled) return; settled = true; clearTimeout(timer); video.removeEventListener("seeked", onSeeked); resolve(); };
      const onSeeked = () => {
        if (typeof video.requestVideoFrameCallback === "function") video.requestVideoFrameCallback(() => done());
        else requestAnimationFrame(() => done());
      };
      video.addEventListener("seeked", onSeeked, { once: true });
      video.currentTime = target;
      timer = setTimeout(done, 1200);
    });
    const queue = [];
    const progress = [];
    const started = performance.now();
    const result = await assembleStoryboardMp4({
      shots, width: 1280, height: 720, fps: 24, videoCodec, encodedCache: new Map(),
      isPaused: () => window.__paused === true,
      onProgress: (_fraction, detail) => {
        if (Number.isFinite(detail?.encodeQueueSize)) queue.push(detail.encodeQueueSize);
        progress.push({ at: performance.now(), frame: detail?.frame ?? null, queue: detail?.encodeQueueSize ?? null });
      },
      drawFrame: async (ctx, shot, localFrame, _g, info) => {
        const video = shot.id === shots[0].id ? videos.a : videos.b;
        await seek(video, (shot.inPoint ?? 0) + localFrame / info.fps);
        ctx.drawImage(video, 0, 0, info.width, info.height);
        drawCaption(ctx, shot, info.width, info.height);
      },
      renderAudio: (timeline) => renderStoryboardAudio({
        entries: timeline,
        decode: async (context, source) => context.decodeAudioData(await (await fetch(source)).arrayBuffer()),
      }).then((mix) => mix.buffer),
    });
    const bytes = new Uint8Array(await result.blob.arrayBuffer());
    let binary = ""; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return { ms: performance.now() - started, frames: result.frames, duration: result.duration, videoCodec, base64: btoa(binary), bytes: bytes.length, srt: buildStoryboardSrt(shots, { fps: 24 }), queue, progress, pauseWindow: window.__pauseWindow };
  }, { videoCodec });

  await page.evaluate(() => { window.__paused = false; window.__pauseWindow = null; });
  const pausedPromise = encode();
  await sleep(1000);
  const pausedAt = Date.now();
  await page.evaluate(() => { window.__paused = true; window.__pauseWindow = { start: performance.now(), end: null }; });
  await sleep(2500);
  await page.evaluate(() => { window.__paused = false; window.__pauseWindow.end = performance.now(); });
  const pausedForMs = Date.now() - pausedAt;
  const paused = await pausedPromise;
  const clean = await encode();
  const vp9First = await encode({ videoCodec: "vp9" });
  const vp9Second = await encode({ videoCodec: "vp9" });
  const aiResult = await ai;
  clearInterval(queuePoll);
  const metrics = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return { frames: window.__frames, enc: window.__enc, memory: window.__memory }; });
  report.frame = percentiles(metrics.frames, [50, 95, 99]);
  report.encodeQueue = percentiles(metrics.enc, [50, 95, 99]);
  report.memory = percentiles(metrics.memory, [50, 95]);
  report.ai = aiResult;
  report.gpuQueue = queueSamples;
  report.pause = {
    pausedForMs,
    pausedExportMs: paused.ms,
    cleanExportMs: clean.ms,
    deltaMs: paused.ms - clean.ms,
    hashEqual: sha(Buffer.from(paused.base64, "base64")) === sha(Buffer.from(clean.base64, "base64")),
    queue: percentiles(paused.queue, [50, 95, 99]),
    framesDuringPause: (() => {
      const window = paused.pauseWindow;
      if (!window?.end) return null;
      const frames = paused.progress.filter((entry) => entry.at >= window.start && entry.at <= window.end).map((entry) => entry.frame).filter((value) => value !== null);
      return { samples: frames.length, min: frames.length ? Math.min(...frames) : null, max: frames.length ? Math.max(...frames) : null, advanced: frames.length ? Math.max(...frames) - Math.min(...frames) : null };
    })(),
  };
  report.h264 = {
    firstMs: paused.ms,
    secondMs: clean.ms,
    firstHash: sha(Buffer.from(paused.base64, "base64")),
    secondHash: sha(Buffer.from(clean.base64, "base64")),
    deterministic: sha(Buffer.from(paused.base64, "base64")) === sha(Buffer.from(clean.base64, "base64")),
  };
  report.vp9 = {
    firstMs: vp9First.ms,
    secondMs: vp9Second.ms,
    firstHash: sha(Buffer.from(vp9First.base64, "base64")),
    secondHash: sha(Buffer.from(vp9Second.base64, "base64")),
    deterministic: sha(Buffer.from(vp9First.base64, "base64")) === sha(Buffer.from(vp9Second.base64, "base64")),
    frames: vp9First.frames,
    duration: vp9First.duration,
    queue: percentiles(vp9First.queue, [50, 95, 99]),
  };
  report.exported = Boolean(report.vp9.firstHash);
  fs.writeFileSync(`${OUT}/headless-final.mp4`, Buffer.from(vp9First.base64, "base64"));
  fs.writeFileSync(`${OUT}/headless-final.srt`, vp9First.srt);
  fs.writeFileSync(`${OUT}/headless-report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  clipServer.close();
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

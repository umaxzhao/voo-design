const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const http = require("http");
const path = require("path");

const OUT = "C:/Data/contention/step2";
const CLIP = "C:/Data/ubot-ai-test/sample.mp4";
const TIMEOUT_MS = 240_000;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const file of fs.readdirSync(OUT)) fs.rmSync(path.join(OUT, file), { force: true });
  const logPath = `${OUT}/run.log`;
  const log = (line) => { fs.appendFileSync(logPath, `${new Date().toISOString()} ${line}\n`); };
  const clipServer = http.createServer((req, res) => {
    const stat = fs.statSync(CLIP);
    res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": stat.size, "Access-Control-Allow-Origin": "*" });
    fs.createReadStream(CLIP).pipe(res);
  });
  await new Promise((r) => clipServer.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${clipServer.address().port}/clip.mp4`;
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  let segment = 0;
  await page.exposeFunction("__appendSegment", (payload) => {
    const file = `${OUT}/segment-${String(segment++).padStart(2, "0")}.json`;
    fs.writeFileSync(file, JSON.stringify(payload, null, 2));
    log(`wrote ${file} (${payload.run ?? ""} frames ${payload.frames?.length ?? 0})`);
  });
  const evaluateStable = async (fn, arg) => {
    try { return await page.evaluate(fn, arg); }
    catch (error) { if (!/Execution context was destroyed/i.test(String(error))) throw error; await page.waitForTimeout(2500); return await page.evaluate(fn, arg); }
  };
  const runOne = async (run, timeoutMs) => evaluateStable(async ({ url, run, timeoutMs }) => {
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const video = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const fps = 10;
    const shot = createShot({ action: "A", duration: video.duration, videoAsset: { url, duration: video.duration, width: video.videoWidth, height: video.videoHeight }, inPoint: 0.2, outPoint: 1.2 });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`step2 timeout after ${timeoutMs}ms`)), timeoutMs);
    const seek = (target) => new Promise(async (resolve) => {
      const waitPresented = () => new Promise((done) => {
        let settled = false;
        const finish = (value) => { if (settled) return; settled = true; done(value); };
        if (typeof video.requestVideoFrameCallback === "function") {
          video.requestVideoFrameCallback((_, meta) => finish(meta.mediaTime));
          // A hidden/headless page may never present a frame callback.
          setTimeout(() => finish(video.currentTime), 500);
        } else requestAnimationFrame(() => finish(video.currentTime));
      });
      video.currentTime = Math.min(video.duration - 0.001, Math.max(0, target));
      await new Promise((done) => { video.addEventListener("seeked", done, { once: true }); setTimeout(done, 1500); });
      resolve(await waitPresented());
    });
    const probe = document.createElement("canvas"); probe.width = 320; probe.height = 180;
    const pctx = probe.getContext("2d", { willReadFrequently: true });
    const frames = [];
    let movie = null;
    try {
      movie = await assembleStoryboardMp4({
        shots: [shot], width: 320, height: 180, fps, videoCodec: "vp9", signal: controller.signal,
        drawFrame: async (ctx, shot, localFrame, _g, info) => {
          const mediaTime = await seek((shot.inPoint ?? 0) + localFrame / fps);
          pctx.drawImage(video, 0, 0, 320, 180);
          const data = pctx.getImageData(0, 0, 320, 180).data;
          const digest = await crypto.subtle.digest("SHA-256", data);
          frames.push({ frame: localFrame, pts: Math.round((localFrame / fps) * 1e6), mediaTime, hash: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("") });
          ctx.drawImage(video, 0, 0, info.width, info.height);
          if (frames.length % 5 === 0) await window.__appendSegment({ run, frames: frames.slice(-5) });
        },
      });
    } catch (error) {
      return { run, error: String(error), frames, visibility: document.visibilityState, hidden: document.hidden };
    } finally { clearTimeout(timer); }
    const bytes = new Uint8Array(await movie.blob.arrayBuffer());
    const mp4Hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
    return { run, frames, mp4Hash, duration: movie.duration, total: movie.frames, visibility: document.visibilityState, hidden: document.hidden };
  }, { url, run, timeoutMs });
  log(`visibility checked in page`);
  const first = await runOne("first", TIMEOUT_MS);
  fs.writeFileSync(`${OUT}/first.json`, JSON.stringify(first, null, 2));
  log(`first: ${first.error ?? `${first.frames.length} frames, mp4 ${first.mp4Hash}`} hidden=${first.hidden} visibility=${first.visibility}`);
  const second = await runOne("second", TIMEOUT_MS);
  fs.writeFileSync(`${OUT}/second.json`, JSON.stringify(second, null, 2));
  log(`second: ${second.error ?? `${second.frames.length} frames, mp4 ${second.mp4Hash}`}`);
  const a = first.frames ?? [];
  const b = second.frames ?? [];
  let firstDiff = -1;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) { if (a[i].hash !== b[i].hash) { firstDiff = i; break; } }
  const summary = {
    firstError: first.error ?? null,
    secondError: second.error ?? null,
    frames: [a.length, b.length],
    firstDiffFrame: firstDiff,
    firstDiff: firstDiff >= 0 ? { a: a[firstDiff], b: b[firstDiff] } : null,
    mediaTimeDrift: firstDiff >= 0 ? b[firstDiff].mediaTime - a[firstDiff].mediaTime : null,
    mediaTimes: [a.map((f) => f.mediaTime), b.map((f) => f.mediaTime)],
    mp4: [first.mp4Hash ?? null, second.mp4Hash ?? null],
    visibility: [first.visibility, second.visibility],
    hidden: [first.hidden, second.hidden],
  };
  fs.writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ firstError: summary.firstError, secondError: summary.secondError, frames: summary.frames, firstDiffFrame: summary.firstDiffFrame, firstDiff: summary.firstDiff, mediaTimeDrift: summary.mediaTimeDrift, mp4: summary.mp4, visibility: summary.visibility, hidden: summary.hidden }, null, 2));
  clipServer.close();
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

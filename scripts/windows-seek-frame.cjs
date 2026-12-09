const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const BASE = "http://192.168.3.153:8765";
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const report = await page.evaluate(async ({ base }) => {
    // The frame number is drawn as a white marker bar whose x position encodes
    // the frame (n mod 30), so a seek can be classified by reading the bar.
    const video = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.preload = "auto"; v.src = `${base}/number_gop2.mp4`; v.onloadeddata = () => resolve(v); v.onerror = () => reject(new Error(`load failed ${v.error?.code}`)); setTimeout(() => resolve(v), 5000); });
    const state = () => ({ readyState: video.readyState, currentTime: video.currentTime, duration: video.duration, seekable: video.seekable.length ? [video.seekable.start(0), video.seekable.end(0)] : [], error: video.error?.code ?? null });
    const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 180;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const readFrameNumber = (expected) => {
      const [r, g, b] = ctx.getImageData(160, 90, 1, 1).data;
      let best = expected;
      let bestDistance = Infinity;
      for (let candidate = Math.max(0, expected - 5); candidate <= expected + 5; candidate += 1) {
        const er = candidate % 256, eg = Math.floor(candidate / 256) % 256, eb = Math.floor(candidate / 65536) % 256;
        const distance = (r - er) ** 2 + (g - eg) ** 2 + (b - eb) ** 2;
        if (distance < bestDistance) { bestDistance = distance; best = candidate; }
      }
      return { best, rgb: [r, g, b], distance: bestDistance };
    };
    const seek = (time) => new Promise((resolve) => {
      const target = Math.min(video.duration - 0.001, Math.max(0, time));
      let settled = false;
      const finish = () => { if (settled) return; settled = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); };
      video.addEventListener("seeked", finish, { once: true });
      video.currentTime = target;
      setTimeout(finish, 1500);
    });
    const samples = [];
    const initial = state();
    for (const target of [0.5, 1.0, 2.0, 3.0, 4.0]) {
      await seek(target);
      ctx.drawImage(video, 0, 0, 320, 180);
      const expected = Math.round(target * 30);
      const decoded = readFrameNumber(expected);
      samples.push({ target, expected, decoded: decoded.best, rgb: decoded.rgb, distance: decoded.distance, offsetFrames: decoded.best - expected, offsetSeconds: (decoded.best - expected) / 30, ...state() });
    }
    return { duration: video.duration, size: [video.videoWidth, video.videoHeight], initial, final: state(), samples };
  }, { base: BASE });
  fs.writeFileSync("C:/Data/contention/compat/seek-frame.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

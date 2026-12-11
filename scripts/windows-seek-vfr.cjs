const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const BASE = "http://192.168.3.153:8765";
const PTS = [0.0, 0.0333333, 0.0666667, 0.1, 0.133333, 0.166667, 0.2, 0.233333, 0.266667, 0.3, 0.333333, 0.366667, 0.4, 0.433333, 0.466667, 0.5, 0.533333, 0.566667, 0.6, 0.633333, 0.666667, 0.7, 0.733333, 0.766667, 0.8, 0.833333, 0.866667, 0.9, 0.933333, 0.966667, 1.0, 1.066667, 1.133333, 1.2, 1.266667, 1.333333, 1.4, 1.466667, 1.533333, 1.6, 1.633333, 1.733333, 1.8, 1.866667, 1.933333, 2.0, 2.033333, 2.133333, 2.2, 2.266667, 2.3, 2.4, 2.466667, 2.533333, 2.6, 2.666667, 2.733333, 2.8, 2.866667, 2.933333, 3.0, 3.066667, 3.133333, 3.2, 3.266667, 3.333333, 3.4, 3.466667, 3.533333, 3.6, 3.666667, 3.733333, 3.8, 3.866667, 3.933333, 4.0, 4.066667, 4.1, 4.2, 4.266667, 4.333333, 4.4, 4.466667, 4.533333, 4.6, 4.633333, 4.733333, 4.8, 4.866667, 4.933333, 5.0, 5.066667, 5.133333, 5.2, 5.266667, 5.333333, 5.4, 5.466667, 5.533333, 5.6, 5.666667, 5.733333, 5.8, 5.866667, 5.933333, 6.0, 6.066667, 6.133333, 6.2, 6.266667, 6.333333, 6.4, 6.466667, 6.533333, 6.6, 6.666667, 6.733333, 6.8, 6.866667, 6.933333, 7.0, 7.066667, 7.133333, 7.2, 7.266667, 7.333333, 7.4, 7.466667, 7.533333, 7.6, 7.666667, 7.733333, 7.8, 7.866667, 7.933333, 8.0, 8.066667, 8.133333, 8.166667, 8.233333, 8.3, 8.4, 8.466667, 8.533333, 8.6, 8.666667, 8.733333, 8.8, 8.866667, 8.933333, 9.0, 9.066667, 9.133333, 9.2, 9.266667, 9.333333, 9.4, 9.466667, 9.533333, 9.6, 9.666667, 9.733333, 9.8, 9.866667, 9.933333, 10.0, 10.066667, 10.133333, 10.2, 10.266667, 10.333333, 10.4, 10.466667, 10.533333, 10.6, 10.666667, 10.733333, 10.8, 10.866667, 10.933333];
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const report = await page.evaluate(async ({ base, pts }) => {
    const video = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.preload = "auto"; v.src = `${base}/number_vfr2.mp4`; v.onloadeddata = () => resolve(v); v.onerror = reject; });
    const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 180; const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const seek = (time) => new Promise((resolve) => { let settled = false; const finish = () => { if (settled) return; settled = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); }; video.addEventListener("seeked", finish, { once: true }); video.currentTime = Math.min(video.duration - 0.001, time); setTimeout(finish, 1500); });
    const samples = [];
    for (const target of [0.5, 1, 2, 3, 4, 5]) {
      let expected = 0; for (let i = 0; i < pts.length; i += 1) if (pts[i] <= target + 1e-4) expected = i;
      await seek(target); ctx.drawImage(video, 0, 0, 320, 180);
      const [r, g, b] = ctx.getImageData(160, 90, 1, 1).data;
      let best = expected, distance = Infinity;
      for (let n = Math.max(0, expected - 8); n <= expected + 8; n += 1) { const d = (r - (n % 256)) ** 2 + (g - (Math.floor(n / 256) % 256)) ** 2 + (b - (Math.floor(n / 65536) % 256)) ** 2; if (d < distance) { distance = d; best = n; } }
      samples.push({ target, expected, decoded: best, offsetFrames: best - expected, expectedPts: pts[expected], decodedNominal: best / 30 });
    }
    return { duration: video.duration, samples, maxAbsOffsetFrames: Math.max(...samples.map((s) => Math.abs(s.offsetFrames))) };
  }, { base: BASE, pts: PTS });
  fs.writeFileSync("C:/Data/contention/compat/seek-vfr.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

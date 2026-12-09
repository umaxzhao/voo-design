const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const BASE = "http://192.168.3.153:8765";
const FILES = ["audio_only.m4a", "truncated.mp4", "4k.mp4", "rotated3.mp4"];
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const report = await page.evaluate(async ({ base, files }) => {
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const rows = [];
    for (const name of files) {
      const url = `${base}/${name}`;
      const row = { file: name };
      const video = await new Promise((resolve) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.preload = "auto"; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = () => resolve(null); setTimeout(() => resolve(v), 10000); });
      if (!video) { row.loaded = false; row.error = video?.error?.code ?? "LOAD_FAILED"; rows.push(row); continue; }
      row.loaded = true;
      row.duration = video.duration;
      row.size = [video.videoWidth, video.videoHeight];
      row.errorCode = video.error?.code ?? null;
      const seek = (time) => new Promise((resolve) => { let settled = false; const finish = () => { if (settled) return; settled = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); }; video.addEventListener("seeked", finish, { once: true }); video.currentTime = Math.min(video.duration - 0.001, Math.max(0, time)); setTimeout(finish, 1500); });
      const shot = createShot({ duration: Number.isFinite(video.duration) ? video.duration : 1, videoAsset: { url, duration: video.duration, width: video.videoWidth, height: video.videoHeight }, inPoint: 0.2, outPoint: 0.8 });
      const started = performance.now();
      try {
        const movie = await assembleStoryboardMp4({
          shots: [shot], width: 320, height: 180, fps: 10,
          drawFrame: async (ctx, shot, localFrame, _g, info) => { await seek((shot.inPoint ?? 0) + localFrame / info.fps); ctx.drawImage(video, 0, 0, info.width, info.height); },
        });
        const bytes = new Uint8Array(await movie.blob.arrayBuffer());
        const surface = document.createElement("canvas"); surface.width = 320; surface.height = 180; const ctx = surface.getContext("2d");
        const out = document.createElement("video"); out.muted = true; out.src = URL.createObjectURL(movie.blob);
        await new Promise((resolve) => { out.onloadedmetadata = resolve; out.onerror = resolve; });
        await new Promise((resolve) => { out.currentTime = Math.min(out.duration / 2, 0.3); out.addEventListener("seeked", resolve, { once: true }); setTimeout(resolve, 1500); });
        ctx.drawImage(out, 0, 0, 320, 180);
        const data = ctx.getImageData(0, 0, 320, 180).data; let lit = 0; for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 30) lit += 1;
        row.output = { ok: true, frames: movie.frames, duration: movie.duration, bytes: bytes.length, litMidFrame: lit };
      } catch (error) {
        row.output = { ok: false, error: error.code ?? String(error.message ?? error) };
      }
      row.ms = Math.round(performance.now() - started);
      rows.push(row);
    }
    return rows;
  }, { base: BASE, files: FILES });
  fs.mkdirSync("C:/Data/contention/compat", { recursive: true });
  fs.writeFileSync("C:/Data/contention/compat/compat2.json", JSON.stringify(report, null, 2));
  for (const row of report) console.log(JSON.stringify(row));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

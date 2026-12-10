const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const BASE = "http://192.168.3.153:8765";
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const report = await page.evaluate(async ({ base }) => {
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const sources = [
      { file: "src_24fps_h264.mp4", inPoint: 0.5, outPoint: 2.5 },
      { file: "src_60fps_vp9.webm", inPoint: 1.0, outPoint: 3.0 },
      { file: "src_25fps_h264.mp4", inPoint: 0.2, outPoint: 2.2 },
    ];
    const videos = [];
    for (const { file } of sources) {
      const video = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.preload = "auto"; v.src = `${base}/${file}`; v.onloadeddata = () => resolve(v); v.onerror = () => reject(new Error(`load ${file}`)); });
      videos.push(video);
    }
    const seek = (video, time) => new Promise((resolve) => {
      let settled = false;
      const finish = () => { if (settled) return; settled = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); };
      video.addEventListener("seeked", finish, { once: true });
      video.currentTime = Math.min(video.duration - 0.001, Math.max(0, time));
      setTimeout(finish, 1500);
    });
    const shots = sources.map((source, index) => createShot({
      duration: videos[index].duration,
      videoAsset: { url: `${base}/${source.file}`, duration: videos[index].duration, width: videos[index].videoWidth, height: videos[index].videoHeight },
      inPoint: source.inPoint, outPoint: source.outPoint,
      captionText: `镜头 ${index + 1}`,
      ...(index > 0 ? { transitionIn: "dissolve", transitionDuration: 0.2 } : {}),
    }));
    const started = performance.now();
    const movie = await assembleStoryboardMp4({
      shots, width: 480, height: 270, fps: 12,
      drawFrame: async (ctx, shot, localFrame, _g, info) => { const index = shots.findIndex((item) => item.id === shot.id); await seek(videos[index], (shot.inPoint ?? 0) + localFrame / info.fps); ctx.drawImage(videos[index], 0, 0, info.width, info.height); },
    });
    const ms = performance.now() - started;
    const expected = shots.reduce((sum, shot) => sum + (shot.outPoint - shot.inPoint), 0) - 0.4;
    const output = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.muted = true; v.src = URL.createObjectURL(movie.blob); v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const audioContext = new OfflineAudioContext(2, 48000, 48000);
    let audioDuration = null;
    try { audioDuration = (await audioContext.decodeAudioData(await movie.blob.arrayBuffer())).duration; } catch {}
    return { ms: Math.round(ms), frames: movie.frames, duration: movie.duration, expectedDuration: expected, videoDuration: output.duration, audioDuration, sizes: [output.videoWidth, output.videoHeight] };
  }, { base: BASE });
  fs.mkdirSync("C:/Data/contention/compat", { recursive: true });
  fs.writeFileSync("C:/Data/contention/compat/mixed-timeline.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

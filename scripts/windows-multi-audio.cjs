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
    const { renderStoryboardAudio } = await import("/src/canvas/storyboard/storyboard_audio.js");
    const url = `${base}/multi_audio.mp4`;
    const video = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.preload = "auto"; v.src = url; v.onloadeddata = () => resolve(v); v.onerror = reject; });
    const seek = (time) => new Promise((resolve) => { let settled = false; const finish = () => { if (settled) return; settled = true; requestAnimationFrame(() => requestAnimationFrame(resolve)); }; video.addEventListener("seeked", finish, { once: true }); video.currentTime = Math.min(video.duration - 0.001, time); setTimeout(finish, 1500); });
    const crossings = (buffer, from, to) => { const data = buffer.getChannelData(0); let n = 0; for (let i = Math.max(1, Math.floor(from * buffer.sampleRate)); i < Math.min(data.length, Math.floor(to * buffer.sampleRate)); i += 1) if ((data[i - 1] < 0) !== (data[i] < 0)) n += 1; return n / (to - from); };
    const context = new OfflineAudioContext(2, 48000, 48000);
    let sourceHz = null;
    try { const source = await context.decodeAudioData(await (await fetch(url)).arrayBuffer()); sourceHz = crossings(source, 0.2, 0.8); } catch (error) { sourceHz = String(error); }
    const shot = createShot({ duration: video.duration, videoAsset: { url, duration: video.duration, width: video.videoWidth, height: video.videoHeight }, inPoint: 0.2, outPoint: 1.2 });
    const movie = await assembleStoryboardMp4({ shots: [shot], width: 320, height: 180, fps: 10, drawFrame: async (ctx, shot, localFrame, _g, info) => { await seek((shot.inPoint ?? 0) + localFrame / info.fps); ctx.drawImage(video, 0, 0, info.width, info.height); }, renderAudio: (timeline) => renderStoryboardAudio({ entries: timeline, decode: async (ctx, source) => ctx.decodeAudioData(await (await fetch(source)).arrayBuffer()) }).then((mix) => mix.buffer) });
    let outputHz = null;
    try { const output = await new OfflineAudioContext(2, 48000, 48000).decodeAudioData(await movie.blob.arrayBuffer()); outputHz = crossings(output, 0.2, 0.8); } catch (error) { outputHz = String(error); }
    return { sourceHz, outputHz, expected440: 880, expected880: 1760 };
  }, { base: BASE });
  fs.mkdirSync("C:/Data/contention/compat", { recursive: true });
  fs.writeFileSync("C:/Data/contention/compat/multi-audio.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

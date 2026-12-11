const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const BASE = "http://192.168.3.153:8765";
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const report = await page.evaluate(async ({ base }) => {
    const video = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.preload = "auto"; v.src = `${base}/multi_audio.mp4`; v.onloadeddata = () => resolve(v); v.onerror = reject; });
    const result = { hasAudioTracks: "audioTracks" in video, audioTracksType: typeof video.audioTracks, length: video.audioTracks?.length ?? null, tracks: [] };
    try { for (const track of video.audioTracks ?? []) result.tracks.push({ id: track.id, label: track.label, language: track.language, enabled: track.enabled }); } catch (error) { result.trackError = String(error); }
    return result;
  }, { base: BASE });
  fs.writeFileSync("C:/Data/contention/compat/audio-tracks-probe.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

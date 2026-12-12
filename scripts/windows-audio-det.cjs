const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const http = require("http");

const OUT = "C:/Data/contention";
const CLIP = "C:/Data/ubot-ai-test/sample.mp4";

(async () => {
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
  const evaluateStable = async (fn, arg) => {
    try { return await page.evaluate(fn, arg); }
    catch (error) { if (!/Execution context was destroyed/i.test(String(error))) throw error; await page.waitForTimeout(2500); return await page.evaluate(fn, arg); }
  };
  const result = await evaluateStable(async ({ url }) => {
    const { assembleStoryboardMp4 } = await import("/src/canvas/storyboard/storyboard_assembly.js");
    const { createShot } = await import("/src/canvas/storyboard/storyboard_model.js");
    const video = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const shot = createShot({ action: "A", duration: video.duration, videoAsset: { url, duration: video.duration, width: video.videoWidth, height: video.videoHeight }, inPoint: 0.2, outPoint: 1.2 });
    const audioContext = new OfflineAudioContext(2, 48000, 48000);
    const osc = audioContext.createOscillator(); const gain = audioContext.createGain(); gain.gain.value = 0.2; osc.frequency.value = 440; osc.connect(gain).connect(audioContext.destination); osc.start(0); osc.stop(1);
    const pcm = await audioContext.startRendering();
    const seek = (target) => new Promise(async (resolve) => {
      const waitPresented = () => new Promise((done) => {
        let settled = false;
        const finish = (value) => { if (settled) return; settled = true; done(value); };
        if (typeof video.requestVideoFrameCallback === "function") { video.requestVideoFrameCallback((_, meta) => finish(meta.mediaTime)); setTimeout(() => finish(video.currentTime), 500); }
        else requestAnimationFrame(() => finish(video.currentTime));
      });
      video.currentTime = Math.min(video.duration - 0.001, Math.max(0, target));
      await new Promise((done) => { video.addEventListener("seeked", done, { once: true }); setTimeout(done, 1000); });
      resolve(await waitPresented());
    });
    const digest = async (bytes) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const boxes = async (bytes) => {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const out = [];
      for (let offset = 0; offset + 8 <= bytes.length;) {
        let size = view.getUint32(offset);
        const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
        if (size === 1) size = Number(view.getBigUint64(offset + 8));
        if (size === 0) size = bytes.length - offset;
        if (!Number.isFinite(size) || size < 8) break;
        out.push({ type, size, sha: await digest(bytes.subarray(offset, offset + size)) });
        offset += size;
      }
      return out;
    };
    const encode = async (audioCodec) => {
      const movie = await assembleStoryboardMp4({
        shots: [shot], width: 320, height: 180, fps: 10, videoCodec: "vp9", audioCodec,
        drawFrame: async (ctx, shot, localFrame, _g, info) => { await seek((shot.inPoint ?? 0) + localFrame / info.fps); ctx.drawImage(video, 0, 0, info.width, info.height); },
        ...(audioCodec === "none" ? {} : { renderAudio: async () => pcm }),
      });
      const bytes = new Uint8Array(await movie.blob.arrayBuffer());
      return { hash: await digest(bytes), bytes, boxes: await boxes(bytes), frames: movie.frames };
    };
    const modes = {};
    for (const codec of ["none", "aac", "opus"]) {
      const first = await encode(codec);
      const second = await encode(codec);
      modes[codec] = { equal: first.hash === second.hash, hashes: [first.hash, second.hash], boxesEqual: JSON.stringify(first.boxes) === JSON.stringify(second.boxes), boxes: [first.boxes, second.boxes] };
    }
    const encodePcm = async (codec) => {
      const chunks = [];
      const encoder = new AudioEncoder({ output: (chunk) => { const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); chunks.push([...data].reduce((h, v) => (Math.imul(h ^ v, 16777619) >>> 0), 2166136261)); }, error: () => {} });
      encoder.configure({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 });
      const block = 1024;
      const channels = [pcm.getChannelData(0), pcm.getChannelData(1)];
      for (let offset = 0; offset < pcm.length; offset += block) {
        const count = Math.min(block, pcm.length - offset);
        const planar = new Float32Array(count * 2);
        for (let channel = 0; channel < 2; channel += 1) planar.set(channels[channel].subarray(offset, offset + count), channel * count);
        const data = new AudioData({ format: "f32-planar", sampleRate: 48000, numberOfFrames: count, numberOfChannels: 2, timestamp: Math.round(offset / 48000 * 1e6), data: planar });
        encoder.encode(data); data.close();
      }
      await encoder.flush(); encoder.close();
      return chunks.join("|");
    };
    const aac = [await encodePcm("mp4a.40.2"), await encodePcm("mp4a.40.2")];
    const opus = [await encodePcm("opus"), await encodePcm("opus")];
    return { modes, aacEncoderEqual: aac[0] === aac[1], opusEncoderEqual: opus[0] === opus[1] };
  }, { url });
  fs.writeFileSync(`${OUT}/audio-det.json`, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ modes: Object.fromEntries(Object.entries(result.modes).map(([k, v]) => [k, { equal: v.equal, boxesEqual: v.boxesEqual, hashes: v.hashes }])), aacEncoderEqual: result.aacEncoderEqual, opusEncoderEqual: result.opusEncoderEqual }, null, 2));
  clipServer.close();
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

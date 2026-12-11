const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const path = require("path");

const OUT = "C:/Data/contention/step3";

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    const { Muxer, ArrayBufferTarget } = await import("/src/tmp_mp4.js");
    const canvas = document.createElement("canvas");
    canvas.width = 1280; canvas.height = 720;
    const ctx = canvas.getContext("2d");
    const total = 40;
    const paint = (index) => {
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, 1280, 720);
      ctx.fillStyle = `hsl(${index * 9}, 70%, 50%)`; ctx.fillRect(100 + index * 12, 200, 200, 200);
    };
    const digest = async (bytes) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const encode = async (codec, config) => {
      paint(0);
      const probe = await VideoEncoder.isConfigSupported({ codec, width: 1280, height: 720, bitrate: 8_000_000, framerate: 24, ...config });
      if (!probe.supported) return { supported: false };
      const chunks = [];
      const errors = [];
      const encoder = new VideoEncoder({ output: (chunk, meta) => { const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); chunks.push({ type: chunk.type, timestamp: chunk.timestamp, duration: chunk.duration, data, meta }); }, error: (error) => errors.push(String(error)) });
      encoder.configure({ codec, width: 1280, height: 720, bitrate: 8_000_000, framerate: 24, ...config });
      for (let index = 0; index < total; index += 1) {
        paint(index);
        const frame = new VideoFrame(canvas, { timestamp: Math.round((index * 1e6) / 24), duration: Math.round(1e6 / 24) });
        encoder.encode(frame, { keyFrame: index % 12 === 0 });
        frame.close();
      }
      await encoder.flush(); encoder.close();
      const hashes = await Promise.all(chunks.map((chunk) => digest(chunk.data)));
      return { supported: true, errors, hash: await digest(new TextEncoder().encode(hashes.join("|"))), count: chunks.length, hashes, chunks };
    };
    const mux = async (chunks, firstMeta) => {
      const target = new ArrayBufferTarget();
      const muxer = new Muxer({ target, video: { codec: "avc", width: 1280, height: 720 }, fastStart: "in-memory" });
      for (const chunk of chunks) {
        muxer.addVideoChunk(new EncodedVideoChunk({ type: chunk.type, timestamp: chunk.timestamp, duration: chunk.duration, data: chunk.data }), chunk.meta ?? firstMeta);
      }
      muxer.finalize();
      return digest(target.buffer);
    };
    const configs = {
      h264Default: ["avc1.42001f", {}],
      h264Realtime: ["avc1.42001f", { latencyMode: "realtime" }],
      h264Quality: ["avc1.42001f", { latencyMode: "quality" }],
      h264Constant: ["avc1.42001f", { bitrateMode: "constant" }],
      h264Software: ["avc1.42001f", { hardwareAcceleration: "prefer-software" }],
      h264NoLatency: ["avc1.64001f", { latencyMode: "realtime", bitrateMode: "constant", hardwareAcceleration: "prefer-software" }],
      vp9: ["vp09.00.10.08", {}],
      av1: ["av01.0.04M.08", {}],
    };
    const table = {};
    let firstChunks = null;
    for (const [name, [codec, config]] of Object.entries(configs)) {
      const a = await encode(codec, config);
      if (!a.supported) { table[name] = { supported: false }; continue; }
      const b = await encode(codec, config);
      firstChunks ??= a.chunks;
      table[name] = { supported: true, reproducible: a.hash === b.hash, chunks: a.count, chunkHashes: a.hashes.slice(0, 6) };
    }
    const firstMeta = firstChunks.find((chunk) => chunk.meta)?.meta ?? null;
    const muxA = await mux(firstChunks, firstMeta);
    const muxB = await mux(firstChunks, firstMeta);
    return { table, mux: { sameChunks: muxA === muxB, hashes: [muxA, muxB] } };
  });
  fs.writeFileSync(`${OUT}/summary.json`, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

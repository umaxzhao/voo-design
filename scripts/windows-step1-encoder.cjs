const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1280; canvas.height = 720;
    const ctx = canvas.getContext("2d");
    const frames = [];
    for (let i = 0; i < 40; i += 1) {
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, 1280, 720);
      ctx.fillStyle = `hsl(${i * 9}, 70%, 50%)`; ctx.fillRect(100 + i * 12, 200, 200, 200);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / 24), duration: Math.round(1e6 / 24) });
      const data = new Uint8Array(await (new OffscreenCanvas(1280, 720)).getContext("2d") ? [] : []);
      frames.push(frame);
    }
    const encode = async (config) => {
      const chunks = [];
      const encoder = new VideoEncoder({ output: (chunk) => { const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); chunks.push(`${chunk.type}:${chunk.timestamp}:${data.length}:${[...data].reduce((h, v) => (Math.imul(h ^ v, 16777619) >>> 0), 2166136261)}`); }, error: () => {} });
      encoder.configure({ codec: "avc1.42001f", width: 1280, height: 720, bitrate: 8_000_000, framerate: 24, ...config });
      for (const [i, frame] of frames.entries()) {
        const copy = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / 24), duration: Math.round(1e6 / 24) });
        encoder.encode(copy, { keyFrame: i === 0 });
        copy.close();
      }
      await encoder.flush();
      encoder.close();
      return chunks.join("|");
    };
    for (const frame of frames) frame.close();
    const configs = {
      default: {},
      threads1: { latencyMode: "quality" },
      realtime: { latencyMode: "realtime" },
    };
    const out = {};
    for (const [name, config] of Object.entries(configs)) {
      const a = await encode(config);
      const b = await encode(config);
      out[name] = { equal: a === b, length: a.length, head: a.slice(0, 120), head2: b.slice(0, 120) };
    }
    return out;
  });
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

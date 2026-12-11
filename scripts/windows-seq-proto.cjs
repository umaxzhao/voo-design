const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs"); const http = require("http");
const CLIP = "C:/Data/ubot-ai-test/sample.mp4";
(async () => {
  const server = http.createServer((req, res) => { const stat = fs.statSync(CLIP); res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": stat.size, "Access-Control-Allow-Origin": "*" }); fs.createReadStream(CLIP).pipe(res); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/clip.mp4`;
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async ({ url }) => {
    const video = await new Promise((resolve, reject) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.src = url; v.onloadedmetadata = () => resolve(v); v.onerror = reject; });
    const seek = (time) => new Promise((resolve) => { video.currentTime = time; video.addEventListener("seeked", resolve, { once: true }); });
    const capture = async (rate) => {
      const started = performance.now(); const perShot = [];
      for (let shot = 0; shot < 25; shot += 1) {
        await seek(0.2);
        video.playbackRate = rate;
        let frames = 0;
        await video.play().catch(() => {});
        await new Promise((resolve) => {
          let settled = false;
          const finish = () => { if (settled) return; settled = true; video.pause(); resolve(); };
          const onFrame = (_, meta) => { if (meta.mediaTime >= 1.4) return finish(); frames += 1; video.requestVideoFrameCallback(onFrame); };
          video.requestVideoFrameCallback(onFrame);
          setTimeout(finish, 5000);
        });
        perShot.push(frames);
      }
      return { ms: performance.now() - started, frames: perShot.reduce((a, b) => a + b, 0), minPerShot: Math.min(...perShot), maxPerShot: Math.max(...perShot) };
    };
    return { normal: await capture(1), double: await capture(2) };
  }, { url });
  fs.writeFileSync("C:/Data/contention/profile/sequential-prototype.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  server.close(); await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const http = require("http");
const crypto = require("crypto");

const CDP = "http://127.0.0.1:9230";
const OUT = "C:/Data/contention";
const ENGINE = "http://127.0.0.1:1234";
const TOKEN = fs.readFileSync("C:/Users/umaxz/.voo-local-engine/auth-token", "utf8").trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

function percentiles(values, ps) {
  if (!values.length) return { count: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const out = { count: sorted.length, avg: sorted.reduce((a, b) => a + b, 0) / sorted.length, max: sorted.at(-1) };
  for (const p of ps) out[`p${p}`] = sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))];
  return out;
}

async function aiRequest(tag) {
  const started = Date.now();
  const res = await fetch(`${ENGINE}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ model: "qwen4-35b-a3b-iq4xs", messages: [{ role: "user", content: "请写一篇 600 字的中文设计评论，讨论电影海报的排版节奏。" }], max_tokens: 600, temperature: 0.2 }),
  });
  const body = await res.text();
  return { tag, ok: res.ok, status: res.status, ms: Date.now() - started, chars: body.length };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const report = { startedAt: new Date().toISOString() };
  const clipPath = "C:/Data/ubot-ai-test/sample.mp4";
  const clipStat = fs.statSync(clipPath);
  const clipServer = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": clipStat.size, "Access-Control-Allow-Origin": "*" });
    fs.createReadStream(clipPath).pipe(res);
  });
  await new Promise((resolve) => clipServer.listen(0, "127.0.0.1", resolve));
  const clipUrl = `http://127.0.0.1:${clipServer.address().port}/sample.mp4`;

  const browser = await chromium.connectOverCDP(CDP);
  const page = browser.contexts().flatMap((context) => context.pages())[0];
  const cdp = await page.context().newCDPSession(page);
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => {});

  const onboarding = page.getByTestId("onboarding-guide-modal");
  if (await onboarding.count()) {
    await page.keyboard.press("Escape").catch(() => {});
    if (await onboarding.count()) await onboarding.getByRole("button").first().click().catch(() => {});
  }
  if (!(await page.locator('[data-testid="design-editor"]').count())) {
    await page.locator('input[type=file]').first().setInputFiles("C:\\Data\\VOO-reference-study-20261206\\qa-artifacts\\voo-bot-12-shots-1207\\VOO Create - 12 Shot Launch - Motion.voo");
    await page.locator('[data-testid="design-editor"]').waitFor({ timeout: 90000 });
  }
  await page.waitForFunction(() => Boolean(window.__vooEditor), null, { timeout: 30000 });
  await page.evaluate(() => {
    const editor = window.__vooEditor;
    const doc = editor.getDocument();
    editor.selectExactly([doc.nodes[0].id]);
  });
  await page.waitForFunction(() => Boolean(window.__vooStoryboard), null, { timeout: 30000 });

  const setup = await page.evaluate(async ({ clipUrl }) => {
    const meta = await new Promise((resolve, reject) => {
      const video = document.createElement("video");
      video.crossOrigin = "anonymous";
      video.src = clipUrl;
      video.onloadedmetadata = () => resolve({ duration: video.duration, width: video.videoWidth, height: video.videoHeight });
      video.onerror = () => reject(new Error("clip metadata failed"));
    });
    const board = window.__vooStoryboard;
    const first = await board.edit({ op: "add", videoUrl: clipUrl, duration: meta.duration, width: meta.width, height: meta.height, text: "镜头 A" });
    const second = await board.edit({ op: "add", videoUrl: clipUrl, duration: meta.duration, width: meta.width, height: meta.height, text: "镜头 B" });
    await board.edit({ op: "trim", index: 0, inPoint: 0, outPoint: 1 });
    await board.edit({ op: "trim", index: 1, inPoint: 0, outPoint: 1 });
    await board.edit({ op: "transition", index: 1, type: "dissolve", duration: 0.2 });
    await board.edit({ op: "subtitle", index: 1, subtitleIn: 0.1, subtitleOut: 0.8 });
    await board.edit({ op: "audio", index: 0, volume: 0.8, fadeIn: 0.1 });
    await board.edit({ op: "audio", index: 1, volume: 0.4, fadeOut: 0.2 });
    return { meta, shots: second.shots.length, srt: second.srt };
  }, { clipUrl });
  report.setup = setup;

  await page.evaluate(() => {
    window.__cont = { frames: [], longTasks: [], enc: [] };
    let last = performance.now();
    const tick = (now) => {
      window.__cont.frames.push({ dt: now - last, phase: window.__phase });
      last = now;
      window.__cont.raf = requestAnimationFrame(tick);
    };
    window.__phase = "baseline";
    window.__cont.raf = requestAnimationFrame(tick);
    new PerformanceObserver((list) => { for (const entry of list.getEntries()) window.__cont.longTasks.push({ at: entry.startTime, duration: entry.duration }); }).observe({ type: "longtask", buffered: true });
    const Native = window.VideoEncoder;
    window.VideoEncoder = new Proxy(Native, {
      construct(target, args) {
        const encoder = new target(...args);
        const timer = setInterval(() => window.__cont.enc.push(encoder.encodeQueueSize), 50);
        const close = encoder.close.bind(encoder);
        encoder.close = () => { clearInterval(timer); close(); };
        return encoder;
      },
    });
  });

  const ai = aiRequest("qwen");
  await sleep(1000);
  await page.evaluate(() => { window.__phase = "combined"; window.__combinedStart = performance.now(); });
  const exportStarted = Date.now();
  const exportPromise = page.evaluate(async () => {
    const result = await window.__vooStoryboard.edit({ op: "export" });
    return { exported: result.exported, movie: result.movie };
  });
  await sleep(2000);
  let frozen = false;
  try {
    await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
    frozen = true;
    await sleep(3000);
    await cdp.send("Page.setWebLifecycleState", { state: "active" });
  } catch (error) {
    report.freezeError = String(error);
  }
  const exported = await exportPromise;
  report.exportMs = Date.now() - exportStarted;
  report.frozen = frozen;
  const aiResult = await ai;
  report.ai = aiResult;
  await page.evaluate(() => { window.__phase = "after"; });

  const metrics = await page.evaluate(() => {
    cancelAnimationFrame(window.__cont.raf);
    return { frames: window.__cont.frames, longTasks: window.__cont.longTasks, enc: window.__cont.enc, combinedStart: window.__combinedStart };
  });
  for (const phase of ["baseline", "combined", "after"]) {
    report[phase] = { frame: percentiles(metrics.frames.filter((f) => f.phase === phase).map((f) => f.dt), [50, 95, 99]) };
  }
  report.longTasks = percentiles(metrics.longTasks.filter((e) => e.at >= (metrics.combinedStart ?? 0)).map((e) => e.duration), [50, 95]);
  report.encodeQueue = percentiles(metrics.enc, [50, 95, 99]);
  report.exported = Boolean(exported?.exported);
  if (exported?.movie?.mp4Base64) {
    const bytes = Buffer.from(exported.movie.mp4Base64, "base64");
    const mp4Path = `${OUT}/storyboard-export.mp4`;
    fs.writeFileSync(mp4Path, bytes);
    fs.writeFileSync(`${OUT}/storyboard.srt`, exported.movie.srt ?? "");
    report.mp4 = { path: mp4Path, bytes: bytes.length, sha256: sha(bytes) };
    report.srt = { cues: (exported.movie.srt ?? "").trim().split(/\n\s*\n/).filter(Boolean).length, text: (exported.movie.srt ?? "").slice(0, 300) };
    report.movie = { duration: exported.movie.duration, frames: exported.movie.frames, partial: exported.movie.partial };
  } else {
    report.mp4 = null;
  }
  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(`${OUT}/final-report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  clipServer.close();
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

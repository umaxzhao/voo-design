const { chromium } = require("C:/Data/voo_build2/node_modules/playwright");
const fs = require("fs");
const crypto = require("crypto");

const ENGINE = "http://127.0.0.1:1234";
const OUT = "C:/Data/contention";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function probeEngine() {
  const paths = ["/health", "/v1/models", "/slots", "/metrics", "/queue", "/jobs", "/props"];
  const out = {};
  for (const p of paths) {
    const started = Date.now();
    try {
      const res = await fetch(ENGINE + p, { signal: AbortSignal.timeout(3000) });
      const text = (await res.text()).slice(0, 500);
      out[p] = { status: res.status, ms: Date.now() - started, text };
    } catch (error) { out[p] = { error: String(error), ms: Date.now() - started }; }
  }
  return out;
}

async function aiRequest(tag, prompt, maxTokens = 384) {
  const started = Date.now();
  try {
    const res = await fetch(ENGINE + "/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "qwen4-35b-a3b-iq4xs", messages: [{ role: "user", content: prompt }], max_tokens: maxTokens, temperature: 0.2 }),
    });
    const body = await res.text();
    return { tag, ok: res.ok, status: res.status, ms: Date.now() - started, chars: body.length, body: body.slice(0, 300) };
  } catch (error) { return { tag, error: String(error), ms: Date.now() - started }; }
}

function percentiles(values, ps) {
  if (!values.length) return {};
  const sorted = [...values].sort((a, b) => a - b);
  const out = { count: sorted.length, max: sorted.at(-1), avg: sorted.reduce((a, b) => a + b, 0) / sorted.length };
  for (const p of ps) out[`p${p}`] = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p / 100))];
  return out;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const report = { startedAt: new Date().toISOString(), host: {}, engineProbes: {}, phases: {}, ai: [], export: {}, checks: {} };
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9225");
  const page = browser.contexts().flatMap((context) => context.pages())[0];
  report.host = await page.evaluate(() => ({ href: location.href, userAgent: navigator.userAgent, cores: navigator.hardwareConcurrency, crossOriginIsolated, webCodecs: { video: typeof VideoEncoder, audio: typeof AudioEncoder } }));
  report.engineProbes.before = await probeEngine();

  report.prepared = await page.evaluate(() => {
    const editor = window.__vooEditor;
    const doc = editor.getDocument();
    const animated = doc.nodes.map((node, index) => index < 80 ? {
      ...node,
      animations: [
        { property: "x", keyframes: [{ time: 0, value: node.x, easing: "linear" }, { time: 8, value: node.x + 80, easing: "linear" }] },
        { property: "opacity", keyframes: [{ time: 0, value: 1, easing: "linear" }, { time: 4, value: 0.55, easing: "linear" }, { time: 8, value: 1, easing: "linear" }] },
      ],
    } : node);
    editor.setDoc({ ...doc, nodes: animated, timeline: { duration: 8, fps: 24 } });
    return { nodes: animated.length, animated: 80, duration: 8, fps: 24 };
  });
  if (await page.getByTestId("design-export-dialog").count()) await page.keyboard.press("Escape");
  if (!(await page.getByTestId("editor-motion-timeline").count())) await page.evaluate(() => window.dispatchEvent(new Event("voo:toggle-motion-timeline")));
  await page.getByTestId("editor-motion-timeline").waitFor({ timeout: 15000 });
  const setPlaying = async (on) => {
    const button = page.getByTestId("motion-play");
    const label = (await button.getAttribute("aria-label")) || "";
    const playing = /pause/i.test(label);
    if (playing !== on) await button.click();
  };

  await page.evaluate(() => {
    window.__phase = "baseline";
    window.__cont = { frames: [], longTasks: [], enc: [], combinedStart: null };
    let last = performance.now();
    const tick = (now) => {
      window.__cont.frames.push({ dt: now - last, phase: window.__phase, at: now });
      last = now;
      window.__cont.raf = requestAnimationFrame(tick);
    };
    window.__cont.raf = requestAnimationFrame(tick);
    new PerformanceObserver((list) => { for (const entry of list.getEntries()) window.__cont.longTasks.push({ at: entry.startTime, duration: entry.duration }); }).observe({ type: "longtask", buffered: true });
    const Native = window.VideoEncoder;
    window.__cont.encSamples = [];
    window.VideoEncoder = new Proxy(Native, {
      construct(target, args) {
        const encoder = new target(...args);
        const timer = setInterval(() => { window.__cont.encSamples.push({ at: performance.now(), queue: encoder.encodeQueueSize }); }, 50);
        const close = encoder.close.bind(encoder);
        encoder.close = () => { clearInterval(timer); close(); };
        return encoder;
      },
    });
  });

  await setPlaying(true);
  await sleep(5000);

  await page.evaluate(() => { window.__phase = "combined"; window.__cont.combinedStart = performance.now(); });
  const aiA = aiRequest("long-a", "请写一篇 800 字的中文设计评论，主题是电影海报的排版节奏。", 700);
  const aiB = aiRequest("long-b", "请分析一张瑞士风格海报的网格、字号层级和留白，写 800 字。", 700);
  report.engineProbes.duringStart = await probeEngine();

  const downloadPromise = page.waitForEvent("download", { timeout: 420000 }).catch(() => null);
  const exportStarted = Date.now();
  await page.getByTestId("titlebar-export").click();
  const dialog = page.getByTestId("design-export-dialog");
  await dialog.waitFor({ timeout: 15000 });
  await dialog.getByRole("button", { name: "MP4", exact: true }).click();
  const oneX = dialog.getByRole("button", { name: "1×", exact: true });
  if (await oneX.count()) await oneX.click();
  await dialog.getByRole("button", { name: "导出", exact: true }).click();
  const download = await downloadPromise;
  let mp4Path = null;
  if (download) {
    mp4Path = `${OUT}/contended-export.mp4`;
    await download.saveAs(mp4Path);
  } else {
    const dir = "C:/Users/root/Downloads";
    if (fs.existsSync(dir)) {
      const newest = fs.readdirSync(dir).map((name) => ({ name, full: `${dir}/${name}`, at: fs.statSync(`${dir}/${name}`).mtimeMs })).filter((entry) => entry.name.toLowerCase().endsWith(".mp4")).sort((a, b) => b.at - a.at)[0];
      if (newest && newest.at > exportStarted - 5000) mp4Path = newest.full;
    }
  }
  report.export = { ms: Date.now() - exportStarted, downloadEvent: Boolean(download), mp4Path };
  if (mp4Path && fs.existsSync(mp4Path)) {
    const bytes = fs.readFileSync(mp4Path);
    report.export.bytes = bytes.length;
    report.export.sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  }

  await setPlaying(false).catch(() => {});
  await page.evaluate(() => { window.__phase = "after"; });
  const ai = await Promise.all([aiA, aiB]);
  report.ai = ai;
  report.engineProbes.duringEnd = await probeEngine();
  await sleep(1000);
  const metrics = await page.evaluate(() => {
    cancelAnimationFrame(window.__cont.raf);
    return { frames: window.__cont.frames, longTasks: window.__cont.longTasks, encSamples: window.__cont.encSamples, combinedStart: window.__cont.combinedStart };
  });
  for (const phase of ["baseline", "combined", "after"]) {
    const frames = metrics.frames.filter((frame) => frame.phase === phase).map((frame) => frame.dt);
    const longTasks = metrics.longTasks.filter((entry) => phase === "combined" ? entry.at >= (metrics.combinedStart ?? 0) : true).map((entry) => entry.duration);
    report.phases[phase] = { frame: percentiles(frames, [50, 95, 99]), longTasks: percentiles(longTasks, [50, 95]) };
  }
  report.encoder = {
    samples: metrics.encSamples.length,
    queue: percentiles(metrics.encSamples.map((sample) => sample.queue), [50, 95, 99]),
  };
  report.checks.storyboardRead = await page.evaluate(async () => {
    try { const state = await window.__vooStoryboard?.read?.(); return { shots: state?.shots?.length ?? 0, srt: typeof state?.srt }; } catch (error) { return { error: String(error) }; }
  });
  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });

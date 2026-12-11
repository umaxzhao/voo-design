// Wall-clock lag between the local LLM becoming loaded (/health) and the
// agent busy label leaving its "loading" state. Runs against the built app
// (dist/) with a real VOO Local Engine, twice (two cold starts).
//
//   VOO_MODELS_DIR=/Volumes/TD/models node tests/e2e/local_model_loading_lag.e2e.mjs
//
// Requires `npm run build` first.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DIST_DIR = path.join(REPO_ROOT, "dist");
const MODELS_DIR = process.env.VOO_MODELS_DIR || "";
const ENGINE_PORT = Number(process.env.VOO_LOCAL_ENGINE_PORT || 1234);
const STATIC_PORT = Number(process.env.VOO_E2E_STATIC_PORT || 8080);
const ENDPOINT = `http://127.0.0.1:${ENGINE_PORT}`;
const MAX_LAG_MS = 1000;

if (!MODELS_DIR) {
  console.log("local_model_loading_lag: skipped (set VOO_MODELS_DIR)");
  process.exit(0);
}
if (!fs.existsSync(path.join(DIST_DIR, "index.html"))) {
  console.error("local_model_loading_lag: dist/ is missing; run `npm run build` first");
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".map": "application/json",
};

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const file = path.resolve(DIST_DIR, `.${pathname === "/" ? "/index.html" : pathname}`);
    if (!file.startsWith(DIST_DIR)) {
      res.statusCode = 403;
      res.end();
      return;
    }
    fs.readFile(file, (error, data) => {
      if (error) {
        res.statusCode = 404;
        res.end("not found");
        return;
      }
      res.setHeader("Content-Type", MIME[path.extname(file)] || "application/octet-stream");
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(STATIC_PORT, "127.0.0.1", () => resolve(server)));
}

async function waitForHealth(timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const health = await (await fetch(`${ENDPOINT}/health`)).json();
      if (health?.ok) return health;
    } catch {
      // not up yet
    }
    await sleep(100);
  }
  throw new Error(`local engine did not start at ${ENDPOINT}`);
}

async function startEngine() {
  const child = spawn(
    process.execPath,
    ["scripts/voo-local-engine.mjs", "--port", String(ENGINE_PORT), "--models-dir", MODELS_DIR],
    { cwd: REPO_ROOT, detached: true, stdio: "ignore" },
  );
  await waitForHealth();
  return child;
}

async function stopEngine(child) {
  if (child?.pid) {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // already gone
    }
    await sleep(800);
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      // already gone
    }
  }
  try {
    execFileSync("pkill", ["-f", "llama-server --host 127.0.0.1"], { stdio: "ignore" });
  } catch {
    // no llama-server left
  }
  await sleep(300);
}

async function loadedLlmModelId() {
  try {
    const health = await (await fetch(`${ENDPOINT}/health`)).json();
    return (health?.memory?.loadedModels || []).find((m) => m.capability === "llm")?.modelId ?? null;
  } catch {
    return null;
  }
}

async function measureOnce(index) {
  const browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${STATIC_PORT}/`, {
      waitUntil: "domcontentloaded",
      timeout: 90000,
    });
    await page.getByRole("button", { name: "Model" }).waitFor({ timeout: 60000 });
    await page.getByText("Poster", { exact: true }).click();
    await page.getByRole("button", { name: "Model" }).click();
    await page.getByRole("option", { name: /^Qwen3 4B/ }).click();
    await page
      .locator("textarea")
      .first()
      .fill("极简咖啡海报：米白背景，标题「晨间咖啡」，副标题「手冲 · 浅烘」，中文排版。");

    const submittedAt = Date.now();
    await page.locator("form button[type=submit]").first().click();

    let loadedAt = null;
    let switchedAt = null;
    let sawLoading = false;
    const readLabel = () =>
      page.evaluate(() => {
        const el = document.querySelector('[data-testid="agent-busy-status"]');
        if (!el) return null;
        return el.getAttribute("data-local-loading");
      }).catch(() => null);

    while (Date.now() - submittedAt < 180000) {
      if (loadedAt === null && (await loadedLlmModelId())) loadedAt = Date.now();
      const label = await readLabel();
      if (label === "true") sawLoading = true;
      if (sawLoading && label === "false") {
        switchedAt = Date.now();
        break;
      }
      await sleep(25);
    }
    if (loadedAt === null || switchedAt === null) {
      throw new Error(
        `run ${index}: could not observe the transition (loaded=${loadedAt}, switched=${switchedAt}, sawLoading=${sawLoading})`,
      );
    }
    const lagMs = switchedAt - loadedAt;
    assert.ok(lagMs >= 0, `run ${index}: label switched before /health reported loaded (${lagMs} ms)`);
    assert.ok(lagMs < MAX_LAG_MS, `run ${index}: loading-label lag ${lagMs} ms exceeds ${MAX_LAG_MS} ms`);
    return { run: index, loadedAt, switchedAt, lagMs };
  } finally {
    await browser.close();
  }
}

const staticServer = await startStaticServer();
const results = [];
try {
  for (let run = 1; run <= 2; run += 1) {
    const engine = await startEngine();
    try {
      results.push(await measureOnce(run));
    } finally {
      await stopEngine(engine);
    }
  }
} finally {
  staticServer.close();
}

console.table(results.map(({ run, lagMs }) => ({ run, lagMs, under1s: lagMs < MAX_LAG_MS })));
console.log(JSON.stringify({ maxLagMs: MAX_LAG_MS, results }, null, 2));

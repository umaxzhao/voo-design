// Mobile layout audit of the Settings local-engine page at 390 px with the
// new disk-space text, ETA, pause/resume and delete-confirm rows.
//
//   VOO_MODELS_DIR=/Volumes/TD/models node tests/e2e/local_engine_settings_mobile.e2e.mjs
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
const STATIC_PORT = Number(process.env.VOO_E2E_STATIC_PORT || 8081);
const ENDPOINT = `http://127.0.0.1:${ENGINE_PORT}`;
const VIEWPORT = { width: Number(process.env.VOO_E2E_VIEWPORT_WIDTH || 390), height: 844 };
const MIN_TARGET_PX = 44;

if (!MODELS_DIR) {
  console.log("local_engine_settings_mobile: skipped (set VOO_MODELS_DIR)");
  process.exit(0);
}
if (!fs.existsSync(path.join(DIST_DIR, "index.html"))) {
  console.error("local_engine_settings_mobile: dist/ is missing; run `npm run build` first");
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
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
    // none
  }
  await sleep(300);
}

const measureLayout = (page, scopeSelector) =>
  page.evaluate((selector) => {
    const scope = document.querySelector(selector);
    if (!scope) return { missing: true };
    const scopeRect = scope.getBoundingClientRect();
    const buttons = [...scope.querySelectorAll("button")]
      .map((button) => {
        const rect = button.getBoundingClientRect();
        return {
          text: (button.innerText || button.getAttribute("aria-label") || "").trim().slice(0, 40),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
      })
      .filter((button) => button.width > 0 && button.height > 0);
    const nonTruncateOverflow = [];
    for (const element of scope.querySelectorAll("*")) {
      if (element.scrollWidth <= element.clientWidth + 1 || element.clientWidth <= 0) continue;
      if (String(element.className).includes("truncate")) continue;
      // Visually hidden live regions are 1px wide on purpose.
      if (String(element.className).includes("sr-only")) continue;
      // Form controls scroll their own value; that is not layout overflow.
      if (["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName)) continue;
      nonTruncateOverflow.push({
        tag: element.tagName,
        className: String(element.className).slice(0, 80),
        text: (element.innerText || "").trim().slice(0, 50),
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      });
    }
    return {
      viewportWidth: window.innerWidth,
      documentScrollWidth: document.documentElement.scrollWidth,
      scope: {
        right: Math.round(scopeRect.right),
        width: Math.round(scopeRect.width),
        scrollWidth: scope.scrollWidth,
        clientWidth: scope.clientWidth,
      },
      buttonsUnder44: buttons.filter((button) => button.height < 44),
      buttonCount: buttons.length,
      nonTruncateOverflow: nonTruncateOverflow.slice(0, 10),
      overflowCount: nonTruncateOverflow.length,
    };
  }, scopeSelector);

const staticServer = await startStaticServer();
const engine = await startEngine();
const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
let report;
try {
  const context = await browser.newContext({ viewport: VIEWPORT });
  const page = await context.newPage();

  // A fake in-flight download exercises the ETA + pause/resume row without
  // downloading anything: the real snapshot is fetched, then annotated.
  let progressBytes = 9_000_000_000;
  await page.route(`${ENDPOINT}/models`, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const target = json.models?.find((model) => model.id === "qwen4-35b-a3b-iq4xs");
    if (target) {
      target.download = {
        status: "downloading",
        percent: 30,
        downloadedBytes: progressBytes,
        totalBytes: 30_700_000_000,
        error: null,
      };
    }
    await route.fulfill({ response, json });
  });
  await page.route(`${ENDPOINT}/models/qwen4-35b-a3b-iq4xs/progress`, async (route) => {
    progressBytes += 600_000_000;
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
      body: JSON.stringify({
        ok: true,
        progress: {
          status: "downloading",
          percent: Math.min(60, Math.round((progressBytes / 30_700_000_000) * 100)),
          downloadedBytes: progressBytes,
          totalBytes: 30_700_000_000,
          error: null,
        },
      }),
    });
  });

  await page.goto(`http://127.0.0.1:${STATIC_PORT}/`, {
    waitUntil: "domcontentloaded",
    timeout: 90000,
  });
  await page.getByRole("button", { name: "Model" }).waitFor({ timeout: 60000 });
  await page.getByText("Settings", { exact: true }).click();
  await page.waitForTimeout(1200);
  await page.getByText("Models", { exact: true }).first().click();
  await page.waitForTimeout(1200);
  await page.getByText("Local", { exact: true }).first().click();
  await page.waitForTimeout(2000);
  await page.getByTestId("onboarding-open-local-models-btn").click();
  await page
    .locator('[data-testid="voo-local-engine-settings"]')
    .waitFor({ timeout: 30000 });
  await page
    .locator('[data-testid="voo-local-engine-settings"]')
    .scrollIntoViewIfNeeded();
  await page.waitForTimeout(2500);

  const progressText = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="local-engine-download-progress"]');
    const text = bar?.parentElement?.querySelector(".break-words");
    if (!text) return null;
    const style = getComputedStyle(text);
    return {
      text: text.innerText,
      scrollWidth: text.scrollWidth,
      clientWidth: text.clientWidth,
      height: text.clientHeight,
      lineHeight: parseFloat(style.lineHeight) || 0,
      whiteSpace: style.whiteSpace,
    };
  });

  report = {
    layoutWithInjectedDownload: await measureLayout(
      page,
      '[data-testid="voo-local-engine-settings"]',
    ),
    progressText,
    pauseButton: await page
      .locator('[data-testid="local-engine-pause-qwen4-35b-a3b-iq4xs"]')
      .count(),
    diskFreeShown: await page.evaluate(() =>
      /free|可用/.test(
        document.querySelector('[data-testid="voo-local-engine-settings"]')?.innerText || "",
      ),
    ),
  };

  // Delete confirmation row.
  const deleteButton = page.locator('[data-testid^="local-engine-delete-"]').first();
  await deleteButton.scrollIntoViewIfNeeded();
  await deleteButton.click();
  await page.locator('[data-testid="local-engine-delete-confirm"]').waitFor({ timeout: 5000 });
  await page.waitForTimeout(300);
  report.deleteConfirm = {
    text: await page.locator('[data-testid="local-engine-delete-confirm"]').innerText(),
    layout: await measureLayout(page, '[data-testid="local-engine-delete-confirm"]'),
  };
  await page.getByRole("button", { name: "Keep" }).click();

  await page.screenshot({ path: "/tmp/voo-eval/mobile-settings-final.png" });

  assert.ok(
    report.layoutWithInjectedDownload.documentScrollWidth <= VIEWPORT.width + 1,
    `page overflows horizontally: ${report.layoutWithInjectedDownload.documentScrollWidth} > ${VIEWPORT.width}`,
  );
  assert.ok(
    report.layoutWithInjectedDownload.scope.scrollWidth <=
      report.layoutWithInjectedDownload.scope.clientWidth + 1,
    "local engine section overflows horizontally",
  );
  assert.deepEqual(
    report.layoutWithInjectedDownload.buttonsUnder44,
    [],
    "buttons smaller than 44 px",
  );
  assert.equal(
    report.layoutWithInjectedDownload.overflowCount,
    0,
    `non-truncate text overflows: ${JSON.stringify(report.layoutWithInjectedDownload.nonTruncateOverflow)}`,
  );
  assert.ok(report.progressText, "progress text is missing");
  assert.ok(
    report.progressText.scrollWidth <= report.progressText.clientWidth + 1,
    "progress text overflows",
  );
  assert.ok(
    report.progressText.whiteSpace !== "nowrap",
    "progress text must wrap, not ellipsize",
  );
  assert.match(report.progressText.text, /~\d+\s?(s|min|h)/, "ETA is missing from the progress text");
  assert.equal(report.pauseButton, 1, "pause action is missing");
  assert.equal(report.diskFreeShown, true, "disk-space text is missing");
  assert.ok(report.deleteConfirm.layout.scope.width <= VIEWPORT.width);
  assert.equal(report.deleteConfirm.layout.overflowCount, 0);
  assert.deepEqual(report.deleteConfirm.layout.buttonsUnder44, []);
} finally {
  await browser.close();
  await stopEngine(engine);
  staticServer.close();
}

console.log(JSON.stringify(report, null, 2));

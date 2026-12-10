/**
 * Browser check for the generated-design HTML sanitizer.
 *
 * Run: node tests/e2e/html-sanitize.e2e.mjs
 * It starts Vite, opens the editor origin in headless Chromium and imports the
 * real sanitizer module from the app.
 */

import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = path.resolve(import.meta.dirname, "../..");

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForHttp(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const port = await freePort();
const vite = spawn("npx", ["vite", "--port", String(port), "--strictPort", "--host", "127.0.0.1"], {
  cwd: ROOT,
  env: { ...process.env, VITE_CLI_BRIDGE_URL: "ws://127.0.0.1:1" },
  stdio: ["ignore", "pipe", "pipe"],
});
vite.stdout.on("data", (chunk) => process.stderr.write(chunk));
vite.stderr.on("data", (chunk) => process.stderr.write(chunk));

let browser;
try {
  await waitForHttp(`http://127.0.0.1:${port}/`);
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "domcontentloaded" });

  const result = await page.evaluate(async () => {
    const { sanitizeGeneratedDesignHtml } = await import("/src/canvas/components/browser_drawer/generated_design_html.js");
    const hostile = `<main>
      <script>alert(1)</script>
      <svg onload="alert(1)" width="100" height="100">
        <image href="https://evil.example/x.png" />
        <a href="https://evil.example">link</a>
        <rect width="10" height="10" fill="#ff0000" />
        <foreignObject><div>bad</div></foreignObject>
      </svg>
      <style>@import url(https://evil.example/a.css); .x{background:url(https://evil.example/b.png)}</style>
      <div style="background-image:url(https://evil.example/c.png)" class="ok">hello</div>
      <img src="https://evil.example/img.png" alt="x" />
    </main>`;
    const safe = `<main><h1>Hi</h1><button>Buy</button><svg viewBox="0 0 10 10"><text x="1" y="2" font-size="12">Hi</text><mask id="m"><rect width="10" height="10" /></mask><use href="#m" /><rect width="10" height="10" fill="#b2ffd6" /></svg><img src="data:image/png;base64,AAAA" alt="pic" /></main>`;
    return {
      hostile: sanitizeGeneratedDesignHtml(hostile),
      safe: sanitizeGeneratedDesignHtml(safe),
      oversize: sanitizeGeneratedDesignHtml(`<main>${"x".repeat(200_000)}</main>`),
    };
  });

  const failures = [];
  for (const forbidden of ["<script", "onload", "<image", "href=", "<foreignObject", "@import", "evil.example", 'src="https']) {
    if (result.hostile.toLowerCase().includes(forbidden.toLowerCase())) failures.push(`hostile output kept ${forbidden}`);
  }
  for (const required of ["<rect", "fill=\"#ff0000\"", "class=\"ok\"", "hello"]) {
    if (!result.hostile.includes(required)) failures.push(`hostile output lost ${required}`);
  }
  for (const required of ["<h1>Hi</h1>", "<button>Buy</button>", "fill=\"#b2ffd6\"", "<text", "font-size", "<mask", 'href="#m"', 'src="data:image/png;base64,AAAA"']) {
    if (!result.safe.includes(required)) failures.push(`safe output lost ${required}`);
  }
  if (result.oversize !== "") failures.push("oversize document was not rejected");

  if (failures.length) throw new Error(failures.join("; "));
  console.log("HTML sanitizer e2e passed");
} finally {
  await browser?.close().catch(() => {});
  vite.kill("SIGTERM");
}

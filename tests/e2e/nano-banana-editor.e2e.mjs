/**
 * Editor-side check for Nano Banana layer import.
 * Run: node tests/e2e/nano-banana-editor.e2e.mjs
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
    try { if ((await fetch(url)).ok) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const sample = {
  version: 1,
  kind: "nano-banana-layers",
  layers: [
    { id: "nano-title", name: "Nano Title", type: "text", x: 20, y: 20, width: 220, height: 40, text: "Nano Title", style: { fill: "#ffffff", fontSize: 24, fontWeight: "700" } },
    { id: "nano-card", name: "Nano Card", type: "shape", kind: "rect", x: 0, y: 0, width: 300, height: 160, fill: "#101014", stroke: "transparent", strokeWidth: 0 },
    { id: "nano-dot", name: "Nano Dot", type: "image", assetId: "asset-1", x: 10, y: 10, width: 32, height: 32, fit: "cover" },
  ],
  assets: { "asset-1": { id: "asset-1", mime: "image/png", dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" } },
};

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
  page.on("pageerror", (error) => process.stderr.write(`[pageerror] ${error.message}\n`));
  await page.goto(`http://127.0.0.1:${port}/?harness=1`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => Boolean(window.__vooEditor), null, { timeout: 30_000 });

  const result = await page.evaluate(async (payload) => {
    const mod = await import("/src/canvas/components/browser_drawer/nano_banana_import.js");
    const engine = window.__vooEditor;
    const summarize = () => {
      const nodes = Object.values(engine.getDocument()?.nodes || {});
      return {
        count: nodes.length,
        kinds: nodes.reduce((acc, node) => { acc[node.kind] = (acc[node.kind] || 0) + 1; return acc; }, {}),
      };
    };
    const before = summarize();
    const imported = await mod.importNanoBananaDesign({ parsed: payload, engine, canCommit: () => true });
    const after = summarize();
    await engine.undo();
    const undone = summarize();
    return { before, after, undone, grouped: imported.grouped };
  }, sample);

  console.log(JSON.stringify(result, null, 1));
  if (result.after.count <= result.before.count) throw new Error("Import added no document nodes");
  if (!result.after.kinds.text) throw new Error("No editable text node");
  if (!result.after.kinds.image) throw new Error("Data-URL image did not become an image layer");
  if (result.undone.count !== result.before.count) throw new Error(`One undo left ${result.undone.count - result.before.count} extra nodes`);
  console.log("Nano Banana editor e2e passed");
} finally {
  await browser?.close().catch(() => {});
  vite.kill("SIGTERM");
}

import { spawn } from "node:child_process";
import { createServer as createHttpServer } from "node:http";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const editorPolicy = "default-src 'self' data: blob:; script-src 'self' blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; worker-src 'self' blob:; font-src 'self' blob: data:";

export async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const bytes of req) {
    size += bytes.length;
    if (size > limit) throw new Error("Canvas payload exceeds size limit");
    chunks.push(bytes);
  }
  return Buffer.concat(chunks, size);
}

function run(program, args, signal) {
  signal?.throwIfAborted();
  return new Promise((ok, fail) => {
    const child = spawn(program, args, { stdio: ["ignore", 2, 2] });
    const stop = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", stop, {once: true});
    child.once("error", fail);
    child.once("close", (code, reason) => {
      signal?.removeEventListener("abort", stop);
      if (code === 0) ok();
      else fail(new Error(`WebKit helper exited with ${reason ?? code}`));
    });
  });
}

// Both export and live refinement open the original editor in their own WebKit
// data store. No user profile, node_modules or development server is required
// when the detail view is launched from a packaged App.
export async function withCanvasWebKit(options) {
  // Keep the original API name for the macOS exporter; other desktop platforms
  // use the same pages and request protocol through the Chromium host.
  if (process.platform !== "darwin") {
    const { withCanvasChromium } = await import("./gpui-canvas-chromium.mjs");
    return withCanvasChromium(options);
  }
  const {temp, signal, token, detail = false, handleRequest} = options;
  const root = fileURLToPath(new URL("../", import.meta.url));
  const host = (detail && process.env.VOO_GPUI_DETAIL_HOST) || join(temp, "export-webkit");
  if (!detail || !process.env.VOO_GPUI_DETAIL_HOST) {
    await run("xcrun", ["swiftc", "-O", join(root, "native/gpui-canvas/tools/export-webkit.swift"), "-o", host], signal);
  }

  const http = createHttpServer();
  let vite, serve;
  try {
    if (detail && process.env.VOO_GPUI_DETAIL_WEB) {
      const { createDetailStaticHandler } = await import("./gpui-canvas-detail-static.mjs");
      serve = await createDetailStaticHandler(process.env.VOO_GPUI_DETAIL_WEB);
    } else {
      const { createServer } = await import("vite");
      const entry = detail ? "detail" : "export";
      const plugin = { name: "voo-gpui-editor", transformIndexHtml() {
        return [{tag: "script", attrs: {type: "module"}, injectTo: "body", children:
          `import("/scripts/gpui-canvas-${entry}-page.mjs").catch(error => window.webkit.messageHandlers.vooExport.postMessage({token: location.hash.slice(1),status:"error",message: String(error)}));` }];
      }};
      vite = await createServer({root, cacheDir: join(temp, "vite"), plugins: [plugin], logLevel: "error",
        server: {middlewareMode: true, watch: null, hmr: {server: http, overlay: false}}});
      serve = vite.middlewares;
    }
    http.on("request", async (req, res) => {
      res.setHeader("Content-Security-Policy", editorPolicy);
      try {
        if (!req.url?.startsWith("/__gpui/")) { await serve(req, res); return; }
        if (req.headers["x-voo-export"] !== token) { res.writeHead(403).end(); return; }
        res.setHeader("Cache-Control", "no-store");
        await handleRequest(req.url.slice("/__gpui/".length), req, res);
      } catch (error) {
        if (!res.headersSent) res.writeHead(400);
        if (!res.destroyed) res.end(error.message);
      }
    });
    await new Promise((ok, fail) => { http.once("error", fail); http.listen(0, "127.0.0.1", ok); });
    signal.throwIfAborted();
    const storeId = randomUUID();
    const query = detail ? "voo-test=1&gpui-detail=1" : "voo-test=1";
    const entry = `http://127.0.0.1:${http.address().port}/?${query}#${token}`;
    let originalError;
    try { await run(host, [entry, "180", storeId], signal); }
    catch (error) { originalError = error; throw error; }
    finally {
      try { await run(host, ["--cleanup", storeId]); }
      catch (error) {
        if (!originalError) throw error;
        console.error(`Could not remove export store ${storeId}: ${error.message}`);
      }
    }
  } finally {
    http.closeAllConnections();
    await vite?.close();
    if (http.listening) await new Promise(ok => http.close(ok));
  }
}

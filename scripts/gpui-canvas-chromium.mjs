import { createServer as createHttpServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { editorPolicy } from "./gpui-canvas-webkit.mjs";

/**
 * Windows counterpart of the WebKit export host. The browser context is a new
 * isolated profile, and the page keeps the exact same bridge and request
 * protocol used by the native Rust canvas.
 */
export async function withCanvasChromium({ temp, signal, token, detail = false, handleRequest }) {
  const { chromium } = await import("playwright");
  const root = fileURLToPath(new URL("../", import.meta.url));
  const http = createHttpServer();
  let vite, serve, browser, context, page;
  const timeoutMs = 180_000;
  let watchdog;
  try {
    if (detail && process.env.VOO_GPUI_DETAIL_WEB) {
      const { createDetailStaticHandler } = await import("./gpui-canvas-detail-static.mjs");
      serve = await createDetailStaticHandler(process.env.VOO_GPUI_DETAIL_WEB);
    } else {
      const { createServer } = await import("vite");
      const entry = detail ? "detail" : "export";
      const plugin = { name: "voo-gpui-editor", transformIndexHtml() {
        return [{ tag: "script", attrs: { type: "module" }, injectTo: "body", children:
          `import("/scripts/gpui-canvas-${entry}-page.mjs").catch(error => window.webkit.messageHandlers.vooExport.postMessage({token: location.hash.slice(1),status:"error",message: String(error)}));` }];
      } };
      vite = await createServer({ root, cacheDir: join(temp, "vite"), plugins: [plugin], logLevel: "error",
        server: { middlewareMode: true, watch: null, hmr: { server: http, overlay: false } } });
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
    await new Promise((resolve, reject) => { http.once("error", reject); http.listen(0, "127.0.0.1", resolve); });
    signal.throwIfAborted();
    const query = detail ? "voo-test=1&gpui-detail=1" : "voo-test=1";
    const entry = `http://127.0.0.1:${http.address().port}/?${query}#${token}`;
    browser = await chromium.launch({ headless: true,
      args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage"] });
    context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
    page = await context.newPage();
    let resolveDone, rejectDone;
    const done = new Promise((resolve, reject) => { resolveDone = resolve; rejectDone = reject; });
    const fail = error => rejectDone(error instanceof Error ? error : new Error(String(error)));
    watchdog = setTimeout(() => fail(new Error("Canvas export timed out.")), timeoutMs);
    const abort = () => fail(signal.reason ?? new Error("Canvas export interrupted"));
    signal.addEventListener("abort", abort, { once: true });
    try {
      await page.exposeFunction("__vooGpuiMessage", body => {
        if (!body || body.token !== token) return;
        if (body.status === "ready" && detail) clearTimeout(watchdog);
        if (body.status === "done") resolveDone();
        if (body.status === "error") fail(new Error(`Canvas export failed: ${body.message ?? "unknown error"}`));
      });
      await page.addInitScript(() => {
        window.webkit = { messageHandlers: { vooExport: {
          postMessage: body => window.__vooGpuiMessage(body),
        } } };
      });
      page.on("pageerror", fail);
      await page.goto(entry, { waitUntil: "domcontentloaded", timeout: timeoutMs });
      await done;
    } finally {
      clearTimeout(watchdog);
      signal.removeEventListener("abort", abort);
    }
  } finally {
    await context?.close().catch(() => {});
    await browser?.close().catch(() => {});
    http.closeAllConnections();
    await vite?.close();
    if (http.listening) await new Promise(resolve => http.close(resolve));
  }
}

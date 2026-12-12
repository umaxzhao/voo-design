import { createServer as createHttpServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import { startCliBridgeServer } from "../../electron/cli_bridge_server.js";

/** Keep the actual listener bound while configuring its bridge and Vite middleware. */
export async function startEditorBrowserServer() {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  // A stable-snapshot run must not reload modules while the browser is mid
  // scenario: concurrent edits elsewhere in the tree would otherwise arrive as
  // HMR updates or a full page reload and invalidate live state. Watching stays
  // on so the dependency optimizer still works; only the update socket is off.
  // vite.config.js stays untouched.
  const stableSnapshot = process.env.VOO_E2E_STABLE_SNAPSHOT === "1";
  // Each bridge URL changes Vite's config hash. Sharing node_modules/.vite
  // across concurrent fixtures invalidated active browsers with 504 errors.
  const cacheDir = await mkdtemp(join(tmpdir(), "voo-editor-vite-"));
  const server = createHttpServer();
  let bridge;
  let vite;
  let closing;
  const close = () => {
    if (closing) return closing;
    closing = (async () => {
      const closeVite = async () => {
        await vite?.close();
        // In pinned Vite 5, close captures the optimizer cancellation before
        // awaiting its entry scan. That scan can create a late optimizer batch.
        // A second idempotent public close cancels that batch before cache removal.
        await vite?.close();
      };
      const results = await Promise.allSettled([closeVite(), bridge?.close()]);
      server.closeAllConnections();
      if (server.listening) {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      }
      // Vite may finish deleting an optimizer batch as its close promise settles.
      // Node retries transient ENOTEMPTY/EBUSY races; permanent errors still reject.
      await rm(cacheDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      const errors = results.filter(result => result.status === "rejected").map(result => result.reason);
      if (errors.length) throw new AggregateError(errors, "Editor fixture server cleanup failed");
    })();
    return closing;
  };
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => { server.removeListener("error", reject); resolve(); });
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    bridge = await startCliBridgeServer({ port: 0, origins: [origin] });
    vite = await createViteServer({
      root,
      cacheDir,
      configFile: fileURLToPath(new URL("../../vite.config.js", import.meta.url)),
      logLevel: "error",
      // Only the editor app is served here. Without explicit entries Vite scans
      // every HTML file under the root, including the website starter template
      // whose root-relative asset paths cannot resolve from website/assets/.
      optimizeDeps: { entries: ["index.html"] },
      define: { "import.meta.env.VITE_CLI_BRIDGE_URL": JSON.stringify(`ws://127.0.0.1:${bridge.port}`) },
      server: {
        middlewareMode: true,
        hmr: stableSnapshot ? false : { server },
        // `hmr: false` alone still creates the update WebSocket, so a watched
        // file change (another agent editing the same tree) can still force a
        // full page reload. No socket at all in a stable snapshot.
        ...(stableSnapshot ? { ws: false } : {}),
        watch: {
          ignored: [
            "**/dist/**",
            // Native/Rust build output is rewritten by other work in the same
            // tree; watching it throws EBUSY on Windows and can crash the run.
            ...(stableSnapshot ? ["**/target/**", "**/tmp/**"] : []),
          ],
        },
      },
    });
    server.on("request", vite.middlewares);
    const reloadModule = async (url, dependencies = []) => {
      const timestamp = Date.now();
      for (const path of [...dependencies, url]) {
        const module = await vite.moduleGraph.getModuleByUrl(path);
        if (!module) throw new Error(`Browser fixture has not loaded ${path}`);
        vite.moduleGraph.invalidateModule(module);
        module.lastHMRTimestamp = timestamp;
      }
      // Exercise a real module replacement without editing repository files.
      vite.ws.send({ type: "update", updates: [{ type: "js-update", path: url,
        acceptedPath: url, timestamp }] });
      return timestamp;
    };
    return { origin, bridge, close, reloadModule, cacheDir };
  } catch (error) {
    try { await close(); }
    catch (cleanupError) { throw new AggregateError([error, cleanupError], "Editor fixture startup failed"); }
    throw error;
  }
}

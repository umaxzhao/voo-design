import { spawn } from "node:child_process";
import { createServer as createHttpServer } from "node:http";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const [input, output, ...extra] = process.argv.slice(2);
if (!input || !output || extra.length || !/\.fig$/i.test(input)) {
  throw new Error("Usage: node scripts/gpui-canvas-export.mjs input.fig new-output-directory");
}
if (process.platform !== "darwin") throw new Error("The system WebKit exporter requires macOS");
const source = resolve(input), destination = resolve(output);
const root = fileURLToPath(new URL("../", import.meta.url));
const token = randomBytes(32).toString("hex");
const abort = new AbortController();
function interrupt(signal) {
  process.exitCode = signal === "SIGINT" ? 130 : 143;
  abort.abort(new Error(`Export interrupted by ${signal}`));
}
process.on("SIGINT", interrupt);
process.on("SIGTERM", interrupt);

async function requireNewDirectory() {
  try { await lstat(destination); }
  catch (error) { if (error.code === "ENOENT") return; throw error; }
  throw new Error(`Output already exists: ${destination}`);
}
function run(program, args, signal = abort.signal) {
  signal?.throwIfAborted();
  return new Promise((ok, fail) => {
    const child = spawn(program, args, { stdio: ["ignore", "inherit", "inherit"] });
    const stop = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", stop, { once: true });
    child.once("error", fail);
    child.once("close", (code, reason) => {
      signal?.removeEventListener("abort", stop);
      if (code === 0) ok();
      else fail(new Error(`${basename(program)} exited with ${reason ?? code}`));
    });
  });
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const bytes of req) {
    size += bytes.length;
    if (size > limit) throw new Error("Export payload exceeds the tile size limit");
    chunks.push(bytes);
  }
  return Buffer.concat(chunks, size);
}

let temp, working, vite, http;
try {
  await requireNewDirectory();
  const bytes = await readFile(source);
  const config = { sourceName: basename(source), sourceSha256: createHash("sha256").update(bytes).digest("hex") };
  await mkdir(dirname(destination), { recursive: true });
  working = await mkdtemp(destination + ".building-");
  temp = await mkdtemp(join(tmpdir(), "voo-gpui-webkit-"));
  const host = join(temp, "export-webkit");
  await run("xcrun", ["swiftc", "-O", join(root, "native/gpui-canvas/tools/export-webkit.swift"), "-o", host]);

  const tiles = new Set();
  let manifest, timings;
  const plugin = {
    name: "voo-local-gpui-export",
    transformIndexHtml() {
      return [{ tag: "script", attrs: { type: "module" }, injectTo: "body", children:
        'import("/scripts/gpui-canvas-export-page.mjs").catch(error => window.webkit.messageHandlers.vooExport.postMessage({token: location.hash.slice(1),status:"error",message: String(error)}));' }];
    },
    configureServer(server) {
      server.middlewares.use("/__gpui", async (req, res) => {
        try {
          if (req.headers["x-voo-export"] !== token) { res.writeHead(403).end(); return; }
          const name = req.url.slice(1);
          if (name === "config") console.log("Opening local WebKit export page");
          if (name === "source") console.log("Importing " + config.sourceName);
          if (name === "level-0-0-0.png") console.log("Writing page textures");
          if (req.method === "GET" && name === "source") {
            res.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" }).end(bytes);
          } else if (req.method === "GET" && name === "config") {
            res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(config));
          } else if (req.method === "POST" && /^level-[0-3]-\d+-\d+\.png$/.test(name)) {
            const buffer = await readBody(req, 1024 * 1024 * 4 + 65536);
            if (!buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) throw new Error("Invalid PNG");
            await writeFile(join(working, name), buffer, { flag: "wx" });
            tiles.add(name);
            res.writeHead(204).end();
          } else if (req.method === "POST" && name === "manifest") {
            const data = JSON.parse((await readBody(req, 4 * 1024 * 1024)).toString());
            const names = data.levels.flatMap(level => level.tiles.map(t => t.file));
            if (manifest || data.sourceSha256 !== config.sourceSha256 || data.levels.length !== 4 ||
                names.length !== tiles.size || new Set(names).size !== tiles.size || !names.every(name => tiles.has(name))) {
              throw new Error("Incomplete exported scene");
            }
            timings = { importMs: data.importMs, levelsMs: data.levels.map(level => level.paintAndWriteMs) };
            delete data.importMs;
            for (const level of data.levels) delete level.paintAndWriteMs;
            manifest = data;
            res.writeHead(204).end();
          } else res.writeHead(404).end();
        } catch (error) { res.writeHead(400).end(error.message); }
      });
    },
  };
  const policy = "default-src 'self' data: blob:; script-src 'self' blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; worker-src 'self' blob:; font-src 'self' blob: data:";
  http = createHttpServer();
  vite = await createServer({ root, cacheDir: join(temp, "vite"), plugins: [plugin], logLevel: "error",
    server: { middlewareMode: true, watch: null, hmr: { server: http, overlay: false }, headers: { "Content-Security-Policy": policy } } });
  http.on("request", vite.middlewares);
  await new Promise((ok, fail) => { http.once("error", fail); http.listen(0, "127.0.0.1", ok); });
  const storeId = randomUUID();
  let hostError;
  try {
    await run(host, [`http://127.0.0.1:${http.address().port}/?voo-test=1#${token}`, "180", storeId]);
  } catch (error) {
    hostError = error;
    throw error;
  } finally {
    // WK's network process holds the data store until the rendering host exits.
    // Cleanup must also run after SIGINT, before publishing any scene.
    try { await run(host, ["--cleanup", storeId], null); }
    catch (error) {
      if (!hostError) throw error;
      console.error(`Could not remove export store ${storeId}: ${error.message}`);
    }
  }
  abort.signal.throwIfAborted();
  if (!manifest) throw new Error("The native export host exited before publishing a scene");
  await writeFile(join(working, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
  await requireNewDirectory();
  await rename(working, destination);
  console.log(`Imported ${manifest.nodeCount} nodes in ${timings.importMs} ms`);
  for (const [i, level] of manifest.levels.entries()) console.log(`${level.scale}× ${level.pixelWidth}×${level.pixelHeight}: ${level.tiles.length} PNGs in ${timings.levelsMs[i]} ms`);
  console.log(join(destination, "manifest.json"));
} catch (error) {
  if (!abort.signal.aborted) throw error;
  console.error(abort.signal.reason.message);
} finally {
  try {
    http?.closeAllConnections();
    if (http?.listening) await new Promise(ok => http.close(ok));
    await vite?.close();
  }
  finally {
    if (temp) await rm(temp, { recursive: true, force: true, maxRetries: 4 });
    if (working) await rm(working, { recursive: true, force: true });
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
}

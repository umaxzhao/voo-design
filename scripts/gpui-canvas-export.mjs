import { createHash, randomBytes } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { readBody, withCanvasWebKit } from "./gpui-canvas-webkit.mjs";

const [input, output, ...extra] = process.argv.slice(2);
if (!input || !output || extra.length || !/\.fig$/i.test(input)) {
  throw new Error("Usage: node scripts/gpui-canvas-export.mjs input.fig new-output-directory");
}
if (!["darwin", "win32"].includes(process.platform)) throw new Error("The canvas exporter requires macOS or Windows");
const source = resolve(input), destination = resolve(output);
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
let temp, working;
try {
  await requireNewDirectory();
  const bytes = await readFile(source);
  const config = { sourceName: basename(source), sourceSha256: createHash("sha256").update(bytes).digest("hex"),
    renderer: process.platform === "darwin" ? "system-wkwebview" : "chromium" };
  await mkdir(dirname(destination), { recursive: true });
  working = await mkdtemp(destination + ".building-");
  temp = await mkdtemp(join(tmpdir(), "voo-gpui-webkit-"));
  const tiles = new Set();
  let manifest, timings;
  await withCanvasWebKit({temp, signal: abort.signal, token, async handleRequest(name, req, res) {
    if (name === "config") console.log("Opening local canvas export page");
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
  }});
  abort.signal.throwIfAborted();
  if (!manifest) throw new Error("The native export host exited before publishing a scene");
  // Preserve the input used for the tiles so high zoom can repaint offline.
  await writeFile(join(working, "source.fig"), bytes, { flag: "wx", mode: 0o600 });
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
  if (temp) await rm(temp, { recursive: true, force: true, maxRetries: 4 });
  if (working) await rm(working, { recursive: true, force: true });
  process.off("SIGINT", interrupt);
  process.off("SIGTERM", interrupt);
}

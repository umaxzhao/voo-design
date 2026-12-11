// Private, long-lived helper for a single immutable source. One WebKit render
// can be in flight; cursor activity replaces the one waiting camera position.
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";
import { readBody, withCanvasWebKit } from "./gpui-canvas-webkit.mjs";

const [source, ...extra] = process.argv.slice(2);
if (!["darwin", "win32"].includes(process.platform) || !source || extra.length || !/\.fig$/i.test(source)) {
  throw new Error("Usage on macOS or Windows: node scripts/gpui-canvas-detail.mjs source.fig");
}
const maxSide = 8192, maxPixels = 16 * 1024 * 1024;
const abort = new AbortController();
const lines = createInterface({input: process.stdin, terminal: false});
let waiting, inFlight, poll, eof = false, watchdog;

function reply(id, result) {
  // IDs originate as unsigned Rust integers, and may exceed JS's exact range.
  process.stdout.write(`{"id":${id},${JSON.stringify(result).slice(1)}\n`);
}
function stop() { abort.abort(); }
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
process.stdout.on("error", stop);

function dispatch() {
  if (!poll) return;
  if (!waiting) {
    if (eof && !inFlight) poll.writeHead(204).end();
    return;
  }
  const res = poll;
  inFlight = waiting; waiting = null; poll = null;
  res.writeHead(200, {"Content-Type": "application/json"}).end(JSON.stringify(inFlight));
  watchdog = setTimeout(() => abort.abort(new Error("Timed out rendering the detail viewport")), 90000);
}

lines.on("line", line => {
  let id = "null";
  try {
    if (line.length > 4096) throw new Error("Oversized camera request");
    const view = JSON.parse(line, (key, value, context) => key === "id" && typeof value === "number" ?
      (context?.source ?? (Number.isSafeInteger(value) ? String(value) : "")) : value);
    if (!view || typeof view.id !== "string" || !/^\d{1,20}$/.test(view.id) ||
        BigInt(view.id) > 18446744073709551615n) throw new Error("Invalid camera request ID");
    id = String(BigInt(view.id));
    const {x, y, scale, width, height} = view;
    if (![x, y, scale, x * scale, y * scale].every(Number.isFinite) || scale <= 0 ||
        ![width, height].every(n => Number.isInteger(n) && n > 0 && n <= maxSide) || width * height > maxPixels) {
      throw new Error("Invalid detail viewport or pixel budget exceeded");
    }
    if (waiting) reply(waiting.id, {error: "Superseded camera request"});
    waiting = {id, x, y, scale, width, height};
    dispatch();
  } catch (error) { reply(id, {error: error.message}); }
});
lines.once("close", () => {
  eof = true;
  if (!waiting && !inFlight && !poll) stop();
  else dispatch();
});

let temp;
try {
  const bytes = await readFile(source);
  const config = {sourceName: basename(source), sourceSha256: createHash("sha256").update(bytes).digest("hex")};
  const expected = process.env.VOO_GPUI_EXPECT_SHA256;
  if (expected && config.sourceSha256 !== expected) throw new Error("Original artwork differs from the cached scene");
  temp = await mkdtemp(join(tmpdir(), "voo-gpui-detail-"));
  await withCanvasWebKit({temp, signal: abort.signal, token: randomBytes(32).toString("hex"), detail: true,
    async handleRequest(name, req, res) {
      if (req.method === "GET" && name === "source") {
        res.writeHead(200, {"Content-Type": "application/octet-stream"}).end(bytes);
      } else if (req.method === "GET" && name === "config") {
        res.writeHead(200, {"Content-Type": "application/json"}).end(JSON.stringify(config));
      } else if (req.method === "GET" && name === "next" && !poll && !inFlight) {
        poll = res;
        const heartbeat = setTimeout(() => res.writeHead(202).end(), 20000);
        res.once("close", () => { if (poll === res) poll = null; clearTimeout(heartbeat); });
        dispatch();
      } else if (req.method === "POST" && inFlight && [`result/${inFlight.id}`, `error/${inFlight.id}`].includes(name)) {
        const {id, width, height} = inFlight;
        try {
          if (name.startsWith("error/")) throw new Error((await readBody(req, 4096)).toString());
          const png = await readBody(req, width * height * 5 + 65536);
          if (png.length < 24 || !png.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) ||
              png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height) throw new Error("Unexpected detail PNG");
          if (waiting) reply(id, {error: "Superseded camera request"});
          else reply(id, {png: png.toString("base64")});
        } catch (error) { reply(id, {error: error.message}); }
        inFlight = null;
        clearTimeout(watchdog);
        res.writeHead(204).end();
      } else res.writeHead(404).end();
    }});
} catch (error) {
  const reason = abort.signal.aborted ? abort.signal.reason : error;
  if (reason?.name !== "AbortError") {
    for (const req of [inFlight, waiting]) if (req) reply(req.id, {error: reason.message});
    console.error(reason.message);
    process.exitCode = 1;
  }
} finally {
  clearTimeout(watchdog);
  lines.close();
  process.stdin.destroy();
  if (temp) await rm(temp, {recursive: true, force: true, maxRetries: 4});
}

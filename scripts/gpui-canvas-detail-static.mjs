import { createReadStream, statSync } from "node:fs";
import { extname, isAbsolute, relative, resolve } from "node:path";

const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm", ".json": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".ico": "image/x-icon",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
};

/** Serve only the packaged WebKit page and its assets on the detail host's loopback port. */
export function createDetailStaticHandler(directory) {
  const root = resolve(directory);
  return (req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405).end(); return; }
    let file;
    try {
      const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      file = resolve(root, "." + (path === "/" ? "/index.html" : path));
      const rel = relative(root, file);
      if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error("Invalid path");
      const stat = statSync(file);
      if (!stat.isFile()) throw new Error("Invalid asset");
      res.writeHead(200, {
        "Content-Type": types[extname(file)] ?? "application/octet-stream",
        "Content-Length": stat.size, "X-Content-Type-Options": "nosniff",
      });
    } catch { res.writeHead(404).end(); return; }
    if (req.method === "HEAD") { res.end(); return; }
    const stream = createReadStream(file);
    res.on("close", () => stream.destroy());
    stream.on("error", () => res.destroy()).pipe(res);
  };
}

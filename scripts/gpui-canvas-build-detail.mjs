import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const [output, ...extra] = process.argv.slice(2);
if (!output || extra.length) throw new Error("Usage: node scripts/gpui-canvas-build-detail.mjs new-directory");
const outDir = resolve(output);
await mkdir(outDir);
await build({
  root: fileURLToPath(new URL("../", import.meta.url)),
  plugins: [{
    name: "gpui-detail-page",
    transformIndexHtml: { order: "pre", handler() {
      return [{ tag: "script", attrs: { type: "module", src: "/scripts/gpui-canvas-detail-page.mjs" }, injectTo: "body" }];
    } },
  }],
  build: { outDir, emptyOutDir: false },
});

import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildMcpTools, READ_ONLY_TOOLS } from "../electron/mcp_server/tool_catalog.js";

// Vite already ships the version of esbuild used to build the editor.
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("vite/package.json"))("esbuild");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

await build({
  absWorkingDir: root,
  entryPoints: ["scripts/cli-bridge.mjs", "scripts/mcp-server.mjs", "scripts/tauri-mcp-gateway.mjs"],
  outdir: "src-tauri/resources/mcp",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node18",
  format: "esm",
  banner: { js: 'import { createRequire as __bridgeRequire } from "node:module"; const require = __bridgeRequire(import.meta.url);' },
  external: ["bufferutil", "utf-8-validate"],
  plugins: [{
    name: "snapshot-mcp-tools",
    setup(builder) {
      builder.onLoad({ filter: /[\\/]mcp_server[\\/]tool_catalog\.js$/ }, () => ({
        contents: "export const buildMcpTools = () => " + JSON.stringify(buildMcpTools()) + ";" +
          "export const READ_ONLY_TOOLS = new Set(" + JSON.stringify([...READ_ONLY_TOOLS]) + ");" +
          "export function isReadOnlyTool(name) { return name === 'voo_status' || READ_ONLY_TOOLS.has(name); }",
        loader: "js",
      }));
    },
  }],
});

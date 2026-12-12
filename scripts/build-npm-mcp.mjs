import { chmod, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildMcpTools } from "../electron/mcp_server/tool_catalog.js";
import { BUILTIN_PERSONAS } from "../src/shared/agent_persona.js";

const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));
const OUT_DIR = path.join(REPO_ROOT, "packages/voo-create");

const RUNTIME_SEEDS = [
  "scripts/mcp-server.mjs",
  "electron/mcp_server/stdio_server.js",
  "electron/mcp_server/embedded_bridge.js",
  "electron/mcp_server/canvas_relay.js",
  "electron/mcp_server/preview-http.js",
  "electron/mcp_server/preview-copy.js",
  "electron/mcp_server/preview-page.js",
  "electron/mcp_server/preview-client.js",
  "electron/ws_ipc_adapter.js",
  "src/shared/cli_bridge_protocol.js",
  "src/shared/cli_bridge_token.js",
];

// Ship the full local import closure so the packed stdio server never misses a module.
const RUNTIME_FILES = await collectImportClosure(RUNTIME_SEEDS);

async function collectImportClosure(seeds) {
  const seen = new Set();
  const queue = [...seeds];
  while (queue.length) {
    const rel = queue.shift();
    if (seen.has(rel)) continue;
    let source;
    try {
      source = await readFile(path.join(REPO_ROOT, rel), "utf8");
    } catch {
      throw new Error(`Runtime file is missing: ${rel}`);
    }
    seen.add(rel);
    for (const match of source.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
      let resolved = path.posix.normalize(path.posix.join(path.posix.dirname(rel), match[1]));
      if (!resolved.endsWith(".js") && !resolved.endsWith(".mjs")) resolved += ".js";
      queue.push(resolved);
    }
  }
  return [...seen].sort();
}

const BOT_SUBAGENTS = BUILTIN_PERSONAS.filter((p) => p.bot?.inRoster).map((p) => {
  const slug = `voo-${p.bot.codename.toLowerCase()}`;
  return {
    slug,
    id: p.id,
    codename: p.bot.codename,
    voice: p.bot.voice || "",
    instructions: p.instructions || "Coordinate layout hierarchy, typography, and editable vector layers on the VOO Create canvas.",
  };
});

const VOO_SLASH_COMMAND_CONTENT = [
  "---",
  "description: Open and drive the VOO Create canvas via MCP and delegate to VOO Design Bot subagents.",
  "---",
  "",
  "# /voo - VOO Create Canvas Workflow",
  "",
  "Use the connected `voo` MCP server to work directly on the user's open VOO Create canvas (desktop app or https://voo.run/editor/?mcp=1):",
  "",
  "1. Call `voo_status` first. If `canvasConnected` is false and your client has a built-in side browser panel (such as Antigravity, Codex App, or an IDE browser), open `https://voo.run/editor/?mcp=1` in that side browser panel so the user can watch live edits side-by-side. Otherwise, calling any canvas tool will automatically open `https://voo.run/editor/?mcp=1` in the system browser.",
  "2. Call `inspect_layer_tree` or `describe_selection` to inspect the active document.",
  "3. Delegate specialized tasks to the installed VOO Design Bot subagents when helpful:",
  ...BOT_SUBAGENTS.map((b) => `   - \`${b.slug}\` (${b.codename}): ${b.voice}`),
  "4. Build and edit using native VOO canvas tools (`build_layout`, `create_shape`, `mutate_layer_layout`, `mutate_layer_style`, `mutate_layer_text`, `mutate_auto_layout`, etc.) so every result stays an editable vector layer.",
  "5. Call `capture_canvas` after significant edits to visually verify spacing, alignment, and contrast.",
  "",
].join("\n");

const BIN_TEMPLATE = await readFile(path.join(REPO_ROOT, "scripts/npm-mcp/cli.mjs"), "utf8");
const BIN_ENTRY = BIN_TEMPLATE
  .replace("__VOO_SLASH_COMMAND_MD__", JSON.stringify(VOO_SLASH_COMMAND_CONTENT))
  .replace("__BOT_SUBAGENTS__", JSON.stringify(BOT_SUBAGENTS, null, 2));

const README_MD = [
  "# voo-create",
  "",
  "Connect **VOO Create** to **Claude Code**, **Codex**, and **Antigravity** over MCP, with the `/voo` command (Claude Code), the `$voo` skill (Codex), and all VOO Design Bot subagents (`voo-voo`, `voo-hex`, `voo-milo`, `voo-pip`, `voo-mint`, `voo-mono`, `voo-blue`).",
  "",
  "## Quick install",
  "",
  "```sh",
  "npx -y voo-create install",
  "```",
  "",
  "This writes a self-contained stdio runtime to `~/.voo-create`, registers the `voo` MCP server, installs `/voo`, and adds the Design Bot subagents. Re-run the same command to upgrade; it replaces only voo-create files and entries.",
  "",
  "Then open VOO Create (desktop app or `https://voo.run/editor/?mcp=1` for companion canvas mode) and invoke voo: `/voo` in Claude Code, `$voo` in Codex.",
  "",
  "## Codex",
  "",
  "Codex 0.173+ loads skills from `$CODEX_HOME/skills`. voo-create installs `$CODEX_HOME/skills/voo/SKILL.md`. Codex has no literal `/voo` command: invoke the skill as `$voo` or pick it from the `/skills` menu, while Claude Code uses `/voo`. The MCP server entry is written to `$CODEX_HOME/config.toml`.",
  "",
  "## Standalone documents",
  "",
  "When the server starts, it defaults to standalone mode, with no desktop app or browser canvas. A folder that contains exactly one `.voo` file opens that file; otherwise the current folder is the workspace and documents are created on demand, never eagerly. Set `VOO_MCP_DOCUMENT` to a document or workspace directory, or `VOO_MCP_MODE=connected` to keep the live canvas. The package includes the headless `voo-gpui-editor` engine for the platform it was built on; `VOO_MCP_ENGINE_BIN` overrides it.",
  "",
  "## Uninstall",
  "",
  "```sh",
  "npx -y voo-create uninstall",
  "```",
  "",
  "Removes only the MCP entry, skills, commands, and runtime created by voo-create. Other MCP servers and settings are preserved.",
  "",
  "## Windows and WSL",
  "",
  "Paths with spaces stay separate argument-array entries. In WSL, install and run Codex in the same environment; VOO Create must be reachable at `127.0.0.1` (enable WSL mirrored networking when the app runs on Windows).",
].join("\n") + "\n";

const require = createRequire(path.join(REPO_ROOT, "package.json"));
const wsVersion = JSON.parse(await readFile(require.resolve("ws/package.json"), "utf8")).version;

await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(path.join(OUT_DIR, "bin"), { recursive: true });

for (const rel of RUNTIME_FILES) {
  const dest = path.join(OUT_DIR, rel);
  await mkdir(path.dirname(dest), { recursive: true });
  await cp(path.join(REPO_ROOT, rel), dest);
}

const catalogJs = `const tools = ${JSON.stringify(buildMcpTools(), null, 2)};\nexport function buildMcpTools() { return tools; }\n`;
await writeFile(path.join(OUT_DIR, "electron/mcp_server/tool_catalog.js"), catalogJs);
await writeFile(path.join(OUT_DIR, "bin/voo-create.mjs"), BIN_ENTRY);
await chmod(path.join(OUT_DIR, "bin/voo-create.mjs"), 0o755);
await cp(path.join(REPO_ROOT, "LICENSE"), path.join(OUT_DIR, "LICENSE"));

const ENGINE_NAME = process.platform === "win32" ? "voo-gpui-editor.exe" : "voo-gpui-editor";
const ENGINE_SOURCE = path.join(REPO_ROOT, "native", "gpui-editor", "target", "release", ENGINE_NAME);
let engineStaged = false;
if (existsSync(ENGINE_SOURCE)) {
  await mkdir(path.join(OUT_DIR, "engine"), { recursive: true });
  await cp(ENGINE_SOURCE, path.join(OUT_DIR, "engine", ENGINE_NAME));
  engineStaged = true;
} else {
  process.stdout.write(`warning: no ${ENGINE_NAME} engine build found; the package will not include a headless engine\n`);
}
await writeFile(path.join(OUT_DIR, "README.md"), README_MD);

const pkg = {
  name: "voo-create",
  version: "0.2.3",
  description: "VOO Create MCP server, /voo command (Claude Code), $voo skill (Codex), and Design Bot subagents for Claude Code, Codex, and Antigravity",
  type: "module",
  license: "MIT",
  homepage: "https://voo.run",
  repository: {
    type: "git",
    url: "git+https://github.com/umaxzhao/voo-design.git",
  },
  bin: {
    "voo-create": "bin/voo-create.mjs",
  },
  engines: {
    node: ">=18",
  },
  dependencies: {
    ws: `^${wsVersion}`,
  },
  files: [
    "bin",
    "scripts",
    "electron",
    "src",
    ...(engineStaged ? ["engine"] : []),
    "README.md",
    "LICENSE",
  ],
};

await writeFile(path.join(OUT_DIR, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
process.stdout.write(`Built npm package at ${OUT_DIR} with ${BOT_SUBAGENTS.length} Design Bot subagents\n`);

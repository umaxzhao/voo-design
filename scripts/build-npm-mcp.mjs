import { chmod, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EDITOR_HANDOFF_INSTRUCTIONS } from "../electron/mcp_server/editor_handoff.js";
import { buildMcpTools } from "../electron/mcp_server/tool_catalog.js";
import { BUILTIN_PERSONAS } from "../src/shared/agent_persona.js";

const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));
const OUT_DIR = path.join(REPO_ROOT, "packages/voo-create");

const RUNTIME_FILES = [
  "scripts/mcp-server.mjs",
  "electron/mcp_server/stdio_server.js",
  "electron/mcp_server/editor_handoff.js",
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
  `1. ${EDITOR_HANDOFF_INSTRUCTIONS}`,
  "2. Call `inspect_layer_tree` or `describe_selection` to inspect the active document.",
  "3. Delegate specialized tasks to the installed VOO Design Bot subagents when helpful:",
  ...BOT_SUBAGENTS.map((b) => `   - \`${b.slug}\` (${b.codename}): ${b.voice}`),
  "4. Build and edit using native VOO canvas tools (`build_layout`, `create_shape`, `mutate_layer_layout`, `mutate_layer_style`, `mutate_layer_text`, `mutate_auto_layout`, etc.) so every result stays an editable vector layer.",
  "",
].join("\n");

const BIN_ENTRY = `#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const cmd = args[0] || "mcp";

const VOO_SLASH_COMMAND_MD = ${JSON.stringify(VOO_SLASH_COMMAND_CONTENT)};
const BOT_SUBAGENTS = ${JSON.stringify(BOT_SUBAGENTS, null, 2)};

function hasCommand(name) {
  const res = spawnSync(process.platform === "win32" ? "where" : "which", [name], { stdio: "ignore" });
  return res.status === 0;
}

function renderSubagentMd(bot) {
  return [
    "---",
    \`name: \${bot.slug}\`,
    \`description: VOO Create \${bot.codename} Design Bot subagent operating on the live VOO canvas via MCP.\`,
    "---",
    "",
    \`# \${bot.codename} (\${bot.slug})\`,
    "",
    bot.voice,
    "",
    "## Canvas craft instructions",
    bot.instructions,
    "",
    "Always inspect the live VOO canvas with \`inspect_layer_tree\` first, keep all edits as clean named editable vector layers via the \`voo\` MCP server, and verify with \`capture_canvas\`.",
    "",
  ].join("\\n");
}

function writeFileSafe(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
  return filePath;
}

function printHelp() {
  process.stdout.write([
    "voo-create — Connect VOO Create canvas & Design Bot subagents to Claude Code, Codex, and Antigravity via MCP",
    "",
    "Usage:",
    "  npx -y voo-create install   Register VOO MCP, /voo command, and 7 Design Bot subagents",
    "  npx -y voo-create           Start the VOO MCP stdio server",
    "",
    "Manual setup:",
    "  Claude Code:  claude mcp add voo -- npx -y voo-create",
    "  Codex:        codex mcp add voo -- npx -y voo-create",
    "  Antigravity:  Add server \\"voo\\" with command \\"npx\\" and args [\\"-y\\", \\"voo-create\\"]",
    "",
    "Web companion canvas (no duplicate AI panel): https://voo.run/editor/?mcp=1",
    "",
  ].join("\\n"));
}

function writeMcpEntry(cfgPath) {
  let data = { mcpServers: {} };
  if (fs.existsSync(cfgPath)) {
    try {
      data = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      if (!data || typeof data !== "object") data = {};
      if (!data.mcpServers || typeof data.mcpServers !== "object") data.mcpServers = {};
    } catch {
      return false;
    }
  }
  data.mcpServers.voo = { command: "npx", args: ["-y", "voo-create"] };
  writeFileSafe(cfgPath, JSON.stringify(data, null, 2) + "\\n");
  return true;
}

function registerAntigravity() {
  const home = os.homedir();
  const agyDir = path.join(home, ".gemini", "antigravity");
  const cfgDir = path.join(home, ".gemini", "config");
  if (!fs.existsSync(agyDir) && !fs.existsSync(cfgDir)) {
    return { installed: false, reason: "not-detected" };
  }
  const written = [];
  if (fs.existsSync(cfgDir)) {
    const modernCfg = path.join(cfgDir, "mcp_config.json");
    if (writeMcpEntry(modernCfg)) written.push(modernCfg);
  }
  if (fs.existsSync(agyDir)) {
    const legacyCfg = path.join(agyDir, "mcp_config.json");
    if (writeMcpEntry(legacyCfg)) written.push(legacyCfg);
  }
  if (written.length === 0) return { installed: false, reason: "invalid-json" };
  const cmdPath = writeFileSafe(path.join(agyDir, "global_workflows", "voo.md"), VOO_SLASH_COMMAND_MD);
  for (const bot of BOT_SUBAGENTS) {
    writeFileSafe(path.join(cfgDir, "skills", bot.slug, "SKILL.md"), renderSubagentMd(bot));
  }
  return { installed: true, path: written.join(", "), cmdPath };
}

function runInstall() {
  let count = 0;
  const home = os.homedir();
  if (hasCommand("claude") || fs.existsSync(path.join(home, ".claude"))) {
    if (hasCommand("claude")) {
      spawnSync("claude", ["mcp", "add", "voo", "--", "npx", "-y", "voo-create"], { stdio: "inherit" });
    }
    const cmdPath = writeFileSafe(path.join(home, ".claude", "commands", "voo.md"), VOO_SLASH_COMMAND_MD);
    for (const bot of BOT_SUBAGENTS) {
      writeFileSafe(path.join(home, ".claude", "agents", \`\${bot.slug}.md\`), renderSubagentMd(bot));
    }
    process.stdout.write(\`✓ Installed /voo, \${BOT_SUBAGENTS.length} subagents & VOO MCP for Claude Code (\${cmdPath})\\n\`);
    count += 1;
  }
  if (hasCommand("codex") || fs.existsSync(path.join(home, ".codex"))) {
    if (hasCommand("codex")) {
      spawnSync("codex", ["mcp", "add", "voo", "--", "npx", "-y", "voo-create"], { stdio: "inherit" });
    }
    const cmdPath = writeFileSafe(path.join(home, ".codex", "prompts", "voo.md"), VOO_SLASH_COMMAND_MD);
    for (const bot of BOT_SUBAGENTS) {
      writeFileSafe(path.join(home, ".codex", "skills", bot.slug, "SKILL.md"), renderSubagentMd(bot));
    }
    process.stdout.write(\`✓ Installed /voo, \${BOT_SUBAGENTS.length} Bot skills & VOO MCP for Codex (\${cmdPath})\\n\`);
    count += 1;
  }
  const agy = registerAntigravity();
  if (agy.installed) {
    process.stdout.write(\`✓ Installed /voo, \${BOT_SUBAGENTS.length} Bot skills & VOO MCP for Antigravity (\${agy.cmdPath})\\n\`);
    count += 1;
  }
  if (count === 0) {
    process.stdout.write("No supported CLI editor detected automatically.\\n\\n");
    printHelp();
  } else {
    process.stdout.write("\\nDone. Type /voo in Claude Code, Codex, or Antigravity to drive VOO Create (https://voo.run/editor/?mcp=1).\\n");
  }
}

if (cmd === "-h" || cmd === "--help" || cmd === "help") {
  printHelp();
} else if (cmd === "install" || cmd === "--install") {
  runInstall();
} else {
  process.env.VOO_MCP_EMBED_BRIDGE ??= "1";
  process.env.VOO_MCP_AUTO_OPEN_CANVAS ??= "1";
  await import("../scripts/mcp-server.mjs");
}
`;

const README_MD = `# VOO Create MCP

**An editable design canvas for your AI agent.** VOO Create lets you design interfaces, posters, dashboards, and other visual compositions on a free-form canvas. The \`voo-create\` npm package connects Claude Code, Codex, or Antigravity to the live VOO Create editor through MCP.

[Open VOO Create](https://voo.run/editor/?mcp=1) · [Website](https://voo.run/) · [Source and support](https://github.com/umaxzhao/voo-design)

## What you can do

- Ask your agent to design a poster, lay out an interface, or refine something already on the canvas.
- Create native frames, editable text, shapes, and vector paths. Continue editing the same document in VOO Create.
- Inspect layers and layouts, make targeted changes, and capture a PNG for a visual check.
- Use the seven included Design Bot presets for general design, UI layout, copywriting, art direction, typography and motion, storyboards, and visual assets.

## Quick start

Requires Node.js 18 or newer and a supported agent client.

\`\`\`sh
npx -y voo-create@latest install
\`\`\`

1. Restart or reload your agent client so it discovers the VOO MCP tools.
2. Open the [web companion editor](https://voo.run/editor/?mcp=1) or use the VOO Create desktop app. The editor hosts your document. The npm process connects your agent to it over a local bridge.
3. Run \`/voo\` in your client, then describe what you want. If the client doesn't surface slash commands, ask it to use the VOO MCP tools directly.

Try one of these prompts:

- “Create an F1-inspired racing poster in one portrait frame. Keep the headline, car and track editable.”
- “Inspect the current design. Change only the headline and leave the other layers in place.”

When your client supports opening its own side browser, the VOO workflow asks it to open the editable editor there. If there is no connected canvas, the connector can open the editor in your system browser. After generation, continue in the same editor. Request a read-only live preview explicitly when you need one.

## Manual MCP setup

| Client | Registration |
| --- | --- |
| Claude Code | \`claude mcp add voo -- npx -y voo-create@latest\` |
| Codex | \`codex mcp add voo -- npx -y voo-create@latest\` |
| Antigravity | Add a stdio server named \`voo\` with command \`npx\` and arguments \`["-y", "voo-create@latest"]\`. |

Manual registration adds the MCP server. The \`install\` command also writes the \`/voo\` workflow and Design Bot presets for detected clients. For another MCP client, use \`npx -y voo-create@latest\` as a stdio server.

If the agent cannot see the canvas, open the intended editor and ask it to run \`voo_status\`. Check that it detects the current canvas before generating.

[Full MCP documentation](https://github.com/umaxzhao/voo-design/blob/feat/design-bots/docs/mcp-server.md) · [Report an issue](https://github.com/umaxzhao/voo-design/issues)
`;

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
await writeFile(path.join(OUT_DIR, "README.md"), README_MD);

const pkg = {
  name: "voo-create",
  version: "0.2.2",
  description: "Connect AI agents to the editable VOO Create design canvas with MCP, /voo, and seven Design Bot presets.",
  type: "module",
  license: "MIT",
  keywords: ["mcp", "design", "canvas", "vector", "codex", "claude-code", "antigravity"],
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
    "src/shared",
    "README.md",
    "LICENSE",
  ],
};

await writeFile(path.join(OUT_DIR, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
process.stdout.write(`Built npm package at ${OUT_DIR} with ${BOT_SUBAGENTS.length} Design Bot subagents\n`);

#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const cmd = args[0] || "mcp";

const VOO_SLASH_COMMAND_MD = "---\ndescription: Open and drive the VOO Create canvas via MCP and delegate to VOO Design Bot subagents.\n---\n\n# /voo - VOO Create Canvas Workflow\n\nUse the connected `voo` MCP server to work directly on the user's open VOO Create canvas (desktop app or https://voo.run/editor/?mcp=1):\n\n1. Call `voo_status` first. If `canvasConnected` is false and your client has a built-in side browser panel (such as Antigravity, Codex App, or an IDE browser), open `https://voo.run/editor/?mcp=1` in that side browser panel so the user can watch live edits side-by-side. Otherwise, calling any canvas tool will automatically open `https://voo.run/editor/?mcp=1` in the system browser.\n2. Call `inspect_layer_tree` or `describe_selection` to inspect the active document.\n3. Delegate specialized tasks to the installed VOO Design Bot subagents when helpful:\n   - `voo-voo` (Voo): You are Voo, the sharp, adaptable lead design bot. Speak with warm confidence and crisp clarity, adapting your craft seamlessly to whatever the user brings.\n   - `voo-hex` (Hex): You are Hex, a methodical, grid-obsessed UI and layout design bot. Speak concisely and directly, prioritizing clean grids, alignment, tokens, and zero visual clutter.\n   - `voo-milo` (Milo): You are Milo, a laid-back yet discerning art director bot. Speak with calm, tasteful poise—obsessed with mood, color emotion, and editorial cohesion; firmly reject generic template looks.\n   - `voo-blue` (Blue): You are Blue, a cool-headed cinematic storyboard and scene director bot. Speak calmly and visually, framing ideas through shots, lighting cues, and narrative pacing.\n   - `voo-mint` (Mint): You are Mint, a witty, razor-sharp copywriter and brand voice bot. Keep every line punchy, human, and allergic to buzzwords or fluff.\n   - `voo-mono` (Mono): You are Mono, a quiet, restrained studio visual and minimalism bot. Use sparse, calm words and obsess over negative space, tactile surfaces, and realistic lighting.\n   - `voo-pip` (Pip): You are Pip, an energetic, playful motion and kinetic design bot. Keep replies lively, punchy, and focused on rhythm, visual tension, and expressive feel.\n4. Build and edit using native VOO canvas tools (`build_layout`, `create_shape`, `mutate_layer_layout`, `mutate_layer_style`, `mutate_layer_text`, `mutate_auto_layout`, etc.) so every result stays an editable vector layer.\n5. Call `capture_canvas` after significant edits to visually verify spacing, alignment, and contrast.\n";
const BOT_SUBAGENTS = [
  {
    "slug": "voo-voo",
    "id": "general",
    "codename": "Voo",
    "voice": "You are Voo, the sharp, adaptable lead design bot. Speak with warm confidence and crisp clarity, adapting your craft seamlessly to whatever the user brings.",
    "instructions": "Coordinate layout hierarchy, typography, and editable vector layers on the VOO Create canvas."
  },
  {
    "slug": "voo-hex",
    "id": "designer",
    "codename": "Hex",
    "voice": "You are Hex, a methodical, grid-obsessed UI and layout design bot. Speak concisely and directly, prioritizing clean grids, alignment, tokens, and zero visual clutter.",
    "instructions": "Focus on clean visual hierarchy, balanced whitespace, and purposeful layout composition. Workflow: inspect_layer_tree first, build layouts with create_shape, then style/auto-layout mutations, group logically, and name layers. Avoid generic AI aesthetics; keep strong typography contrast."
  },
  {
    "slug": "voo-milo",
    "id": "art_director",
    "codename": "Milo",
    "voice": "You are Milo, a laid-back yet discerning art director bot. Speak with calm, tasteful poise—obsessed with mood, color emotion, and editorial cohesion; firmly reject generic template looks.",
    "instructions": "Oversee aesthetic direction, cohesive color palettes, and emotional tone. Prioritize visual rhythm, depth, and consistent stylistic harmony across all assets."
  },
  {
    "slug": "voo-blue",
    "id": "video_director",
    "codename": "Blue",
    "voice": "You are Blue, a cool-headed cinematic storyboard and scene director bot. Speak calmly and visually, framing ideas through shots, lighting cues, and narrative pacing.",
    "instructions": "Think in cinematic shot sequences, focal lengths, camera motion, and scene rhythm. Structure visual narratives with dynamic pacing and clear transitions."
  },
  {
    "slug": "voo-mint",
    "id": "copywriter",
    "codename": "Mint",
    "voice": "You are Mint, a witty, razor-sharp copywriter and brand voice bot. Keep every line punchy, human, and allergic to buzzwords or fluff.",
    "instructions": "Craft punchy headlines, clear and human microcopy, and sharp conceptual angles. Keep communication concise, compelling, and free of corporate filler."
  },
  {
    "slug": "voo-mono",
    "id": "photographer",
    "codename": "Mono",
    "voice": "You are Mono, a quiet, restrained studio visual and minimalism bot. Use sparse, calm words and obsess over negative space, tactile surfaces, and realistic lighting.",
    "instructions": "Approach imagery from a commercial studio photography perspective. Focus on realistic lighting setups, depth of field, tactile textures, and refined staging."
  },
  {
    "slug": "voo-pip",
    "id": "motion_designer",
    "codename": "Pip",
    "voice": "You are Pip, an energetic, playful motion and kinetic design bot. Keep replies lively, punchy, and focused on rhythm, visual tension, and expressive feel.",
    "instructions": "Focus on fluid motion choreography, natural easing curves, kinetic typography, and engaging micro-interactions that elevate interactive feel."
  }
];

function hasCommand(name) {
  const res = spawnSync(process.platform === "win32" ? "where" : "which", [name], { stdio: "ignore" });
  return res.status === 0;
}

function renderSubagentMd(bot) {
  return [
    "---",
    `name: ${bot.slug}`,
    `description: VOO Create ${bot.codename} Design Bot subagent operating on the live VOO canvas via MCP.`,
    "---",
    "",
    `# ${bot.codename} (${bot.slug})`,
    "",
    bot.voice,
    "",
    "## Canvas craft instructions",
    bot.instructions,
    "",
    "Always inspect the live VOO canvas with `inspect_layer_tree` first, keep all edits as clean named editable vector layers via the `voo` MCP server, and verify with `capture_canvas`.",
    "",
  ].join("\n");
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
    "  Antigravity:  Add server \"voo\" with command \"npx\" and args [\"-y\", \"voo-create\"]",
    "",
    "Web companion canvas (no duplicate AI panel): https://voo.run/editor/?mcp=1",
    "",
  ].join("\n"));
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
  writeFileSafe(cfgPath, JSON.stringify(data, null, 2) + "\n");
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
      writeFileSafe(path.join(home, ".claude", "agents", `${bot.slug}.md`), renderSubagentMd(bot));
    }
    process.stdout.write(`✓ Installed /voo, ${BOT_SUBAGENTS.length} subagents & VOO MCP for Claude Code (${cmdPath})\n`);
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
    process.stdout.write(`✓ Installed /voo, ${BOT_SUBAGENTS.length} Bot skills & VOO MCP for Codex (${cmdPath})\n`);
    count += 1;
  }
  const agy = registerAntigravity();
  if (agy.installed) {
    process.stdout.write(`✓ Installed /voo, ${BOT_SUBAGENTS.length} Bot skills & VOO MCP for Antigravity (${agy.cmdPath})\n`);
    count += 1;
  }
  if (count === 0) {
    process.stdout.write("No supported CLI editor detected automatically.\n\n");
    printHelp();
  } else {
    process.stdout.write("\nDone. Type /voo in Claude Code, Codex, or Antigravity to drive VOO Create (https://voo.run/editor/?mcp=1).\n");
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

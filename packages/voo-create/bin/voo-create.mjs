#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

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

const MANAGED = "voo-create:managed";
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOME = os.homedir();
const INSTALL_ROOT = path.join(HOME, ".voo-create");
const RUNTIME_DIR = path.join(INSTALL_ROOT, "runtime");
const RUNTIME_MARKER = path.join(RUNTIME_DIR, ".voo-create-runtime.json");
const MCP_ENTRY = path.join(RUNTIME_DIR, "bin", "voo-create.mjs");
const ENGINE_DIR = path.join(RUNTIME_DIR, "engine");

function packagedEngine() {
  const name = process.platform === "win32" ? "voo-gpui-editor.exe" : "voo-gpui-editor";
  const candidate = path.join(ENGINE_DIR, name);
  return fs.existsSync(candidate) ? candidate : null;
}

process.stdout.on("error", (error) => {
  if (error.code !== "EPIPE") throw error;
});

function hasCommand(name) {
  const res = spawnSync(process.platform === "win32" ? "where" : "which", [name], { stdio: "ignore" });
  return res.status === 0;
}

function isWsl() {
  if (process.platform !== "linux") return false;
  try {
    return /microsoft/i.test(fs.readFileSync("/proc/version", "utf8"));
  } catch {
    return false;
  }
}

function codexHome() {
  return process.env.CODEX_HOME ? path.resolve(process.env.CODEX_HOME) : path.join(HOME, ".codex");
}

function writeText(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
  return filePath;
}

function readJson(filePath) {
  if (!fs.existsSync(filePath)) return { ok: true, data: {} };
  try {
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false, reason: "not-an-object" };
    return { ok: true, data };
  } catch {
    return { ok: false, reason: "invalid-json" };
  }
}

function mcpEntry() {
  return { command: process.execPath, args: [MCP_ENTRY] };
}

function isVooMcpEntry(entry) {
  if (!entry || typeof entry !== "object") return false;
  const command = String(entry.command || "");
  const args = Array.isArray(entry.args) ? entry.args.map(String) : [];
  if (args.some((arg) => arg.includes(".voo-create") || arg.includes("voo-create"))) return true;
  return /(^|[/\\])npx(\.cmd)?$/i.test(command) && args.includes("voo-create");
}

function setJsonMcpEntry(filePath, entry) {
  const parsed = readJson(filePath);
  if (!parsed.ok) return { ok: false, file: filePath, reason: parsed.reason };
  const data = parsed.data;
  const servers =
    data.mcpServers && typeof data.mcpServers === "object" && !Array.isArray(data.mcpServers)
      ? data.mcpServers
      : {};
  if (servers.voo && !isVooMcpEntry(servers.voo)) {
    return { ok: false, file: filePath, reason: "foreign-entry" };
  }
  servers.voo = entry;
  data.mcpServers = servers;
  writeText(filePath, JSON.stringify(data, null, 2) + "\n");
  return { ok: true, file: filePath };
}

function removeJsonMcpEntry(filePath) {
  if (!fs.existsSync(filePath)) return { ok: true, file: filePath, removed: false };
  const parsed = readJson(filePath);
  if (!parsed.ok) return { ok: false, file: filePath, reason: parsed.reason };
  const data = parsed.data;
  const servers = data.mcpServers;
  if (!servers || typeof servers !== "object" || Array.isArray(servers) || !servers.voo) {
    return { ok: true, file: filePath, removed: false };
  }
  if (!isVooMcpEntry(servers.voo)) return { ok: false, file: filePath, reason: "foreign-entry" };
  delete servers.voo;
  writeText(filePath, JSON.stringify(data, null, 2) + "\n");
  return { ok: true, file: filePath, removed: true };
}

function renderSkill(name, description, body) {
  return [
    "---",
    `name: ${name}`,
    `description: ${description}`,
    "---",
    "",
    body,
    "",
    `<!-- ${MANAGED} -->`,
    "",
  ].join("\n");
}

function renderSubagentBody(bot) {
  return [
    `# ${bot.codename} (${bot.slug})`,
    "",
    bot.voice,
    "",
    "## Canvas craft instructions",
    bot.instructions,
    "",
    "Always inspect the live VOO canvas with `inspect_layer_tree` first, keep all edits as clean named editable vector layers via the `voo` MCP server, and verify with `capture_canvas`.",
  ].join("\n");
}

function renderSubagentCommand(bot) {
  return [
    "---",
    `name: ${bot.slug}`,
    `description: VOO Create ${bot.codename} Design Bot subagent operating on the live VOO canvas via MCP.`,
    "---",
    "",
    renderSubagentBody(bot),
    "",
    `<!-- ${MANAGED} -->`,
    "",
  ].join("\n");
}

function stripFrontmatter(markdown) {
  if (!markdown.startsWith("---\n")) return markdown;
  const end = markdown.indexOf("\n---\n", 4);
  return end === -1 ? markdown : markdown.slice(end + 5).trimStart();
}

function installTextFile(filePath, content) {
  if (fs.existsSync(filePath)) {
    const existing = fs.readFileSync(filePath, "utf8");
    if (!existing.includes(MANAGED)) return { ok: false, file: filePath, reason: "foreign-file" };
  }
  writeText(filePath, content);
  return { ok: true, file: filePath };
}

function removeTextFile(filePath) {
  if (!fs.existsSync(filePath)) return { ok: true, file: filePath, removed: false };
  const existing = fs.readFileSync(filePath, "utf8");
  if (!existing.includes(MANAGED)) return { ok: false, file: filePath, reason: "foreign-file" };
  fs.rmSync(filePath);
  return { ok: true, file: filePath, removed: true };
}

function resolveWsDir() {
  try {
    const require = createRequire(import.meta.url);
    return path.dirname(require.resolve("ws/package.json"));
  } catch {
    return null;
  }
}

function installRuntime() {
  if (fs.existsSync(RUNTIME_DIR) && !fs.existsSync(RUNTIME_MARKER)) {
    throw new Error(`Refusing to overwrite ${RUNTIME_DIR}: it was not created by voo-create.`);
  }
  const wsDir = resolveWsDir();
  if (!wsDir) throw new Error("Cannot find the ws dependency next to voo-create. Reinstall with npm.");
  fs.rmSync(RUNTIME_DIR, { recursive: true, force: true });
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });
  for (const name of fs.readdirSync(PACKAGE_ROOT)) {
    if (name === "node_modules") continue;
    fs.cpSync(path.join(PACKAGE_ROOT, name), path.join(RUNTIME_DIR, name), { recursive: true });
  }
  fs.cpSync(wsDir, path.join(RUNTIME_DIR, "node_modules", "ws"), { recursive: true });
  const pkg = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, "package.json"), "utf8"));
  writeText(
    RUNTIME_MARKER,
    JSON.stringify({ managed: MANAGED, name: pkg.name, version: pkg.version, installedAt: new Date().toISOString() }, null, 2) + "\n",
  );
  return MCP_ENTRY;
}

function tomlString(value) {
  const text = String(value);
  if (!text.includes("'") && !/[\r\n]/.test(text)) return `'${text}'`;
  return JSON.stringify(text);
}

function findTomlTable(text, header) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === `[${header}]`);
  if (start === -1) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^\s*\[/.test(lines[i])) {
      end = i;
      break;
    }
  }
  let startWithMarker = start;
  if (start > 0 && lines[start - 1].trim() === `# ${MANAGED}`) startWithMarker = start - 1;
  let endWithMarker = end;
  if (end < lines.length && lines[end].trim() === `# ${MANAGED}`) endWithMarker = end + 1;
  return { start: startWithMarker, end: endWithMarker, text: lines.slice(start, end).join("\n") };
}

function isVooTomlBlock(block) {
  return /voo-create|\.voo-create/.test(block.text);
}

function setCodexMcpToml(entry) {
  const filePath = path.join(codexHome(), "config.toml");
  const text = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  const existing = findTomlTable(text, "mcp_servers.voo");
  if (existing && !isVooTomlBlock(existing)) {
    return { ok: false, file: filePath, reason: "foreign-entry" };
  }
  const lines = text.split(/\r?\n/);
  if (existing) lines.splice(existing.start, existing.end - existing.start);
  let next = lines.join("\n").replace(/\s+$/, "");
  const block = [
    `# ${MANAGED}`,
    "[mcp_servers.voo]",
    `command = ${tomlString(entry.command)}`,
    `args = [${entry.args.map(tomlString).join(", ")}]`,
    `# ${MANAGED}`,
  ].join("\n");
  next = next ? `${next}\n\n${block}\n` : `${block}\n`;
  writeText(filePath, next);
  return { ok: true, file: filePath };
}

function removeCodexMcpToml() {
  const filePath = path.join(codexHome(), "config.toml");
  if (!fs.existsSync(filePath)) return { ok: true, file: filePath, removed: false };
  const text = fs.readFileSync(filePath, "utf8");
  const existing = findTomlTable(text, "mcp_servers.voo");
  if (!existing) return { ok: true, file: filePath, removed: false };
  if (!isVooTomlBlock(existing)) return { ok: false, file: filePath, reason: "foreign-entry" };
  const lines = text.split(/\r?\n/);
  lines.splice(existing.start, existing.end - existing.start);
  writeText(filePath, lines.join("\n").replace(/\s+$/, "") + "\n");
  return { ok: true, file: filePath, removed: true };
}

function installCodex(entry, report) {
  const home = codexHome();
  if (!hasCommand("codex") && !fs.existsSync(home)) return false;
  fs.mkdirSync(home, { recursive: true });
  report(setCodexMcpToml(entry), "Codex MCP");
  const skillsDir = path.join(home, "skills");
  report(
    installTextFile(
      path.join(skillsDir, "voo", "SKILL.md"),
      renderSkill(
        "voo",
        "Open and drive the VOO Create canvas through the connected voo MCP server, and delegate to VOO Design Bot skills.",
        stripFrontmatter(VOO_SLASH_COMMAND_MD),
      ),
    ),
    "Codex $voo skill",
  );
  for (const bot of BOT_SUBAGENTS) {
    report(
      installTextFile(
        path.join(skillsDir, bot.slug, "SKILL.md"),
        renderSkill(bot.slug, `VOO Create ${bot.codename} Design Bot for the live VOO canvas.`, renderSubagentBody(bot)),
      ),
      `Codex ${bot.slug} skill`,
    );
  }
  const stalePrompt = path.join(home, "prompts", "voo.md");
  if (fs.existsSync(stalePrompt) && fs.readFileSync(stalePrompt, "utf8") === VOO_SLASH_COMMAND_MD) {
    fs.rmSync(stalePrompt);
  }
  return true;
}

function uninstallCodex(report) {
  const home = codexHome();
  if (!fs.existsSync(home)) return false;
  let removed = false;
  removed = report(removeCodexMcpToml(), "Codex MCP") || removed;
  removed = report(removeTextFile(path.join(home, "skills", "voo", "SKILL.md")), "Codex $voo skill") || removed;
  for (const bot of BOT_SUBAGENTS) {
    removed = report(removeTextFile(path.join(home, "skills", bot.slug, "SKILL.md")), `Codex ${bot.slug} skill`) || removed;
  }
  return removed;
}

function installClaude(entry, report) {
  const home = path.join(HOME, ".claude");
  if (!hasCommand("claude") && !fs.existsSync(home)) return false;
  report(setJsonMcpEntry(path.join(HOME, ".claude.json"), entry), "Claude Code MCP");
  report(installTextFile(path.join(home, "commands", "voo.md"), VOO_SLASH_COMMAND_MD + `\n<!-- ${MANAGED} -->\n`), "Claude Code /voo command");
  for (const bot of BOT_SUBAGENTS) {
    report(installTextFile(path.join(home, "agents", `${bot.slug}.md`), renderSubagentCommand(bot)), `Claude Code ${bot.slug} agent`);
  }
  return true;
}

function uninstallClaude(report) {
  const home = path.join(HOME, ".claude");
  if (!fs.existsSync(home) && !fs.existsSync(path.join(HOME, ".claude.json"))) return false;
  let removed = false;
  removed = report(removeJsonMcpEntry(path.join(HOME, ".claude.json")), "Claude Code MCP") || removed;
  removed = report(removeTextFile(path.join(home, "commands", "voo.md")), "Claude Code /voo command") || removed;
  for (const bot of BOT_SUBAGENTS) {
    removed = report(removeTextFile(path.join(home, "agents", `${bot.slug}.md`)), `Claude Code ${bot.slug} agent`) || removed;
  }
  return removed;
}

function antigravityPaths() {
  const home = HOME;
  return {
    agyDir: path.join(home, ".gemini", "antigravity"),
    cfgDir: path.join(home, ".gemini", "config"),
  };
}

function installAntigravity(entry, report) {
  const { agyDir, cfgDir } = antigravityPaths();
  if (!fs.existsSync(agyDir) && !fs.existsSync(cfgDir)) return false;
  let installed = false;
  if (fs.existsSync(cfgDir)) {
    report(setJsonMcpEntry(path.join(cfgDir, "mcp_config.json"), entry), "Antigravity MCP");
    installed = true;
  }
  if (fs.existsSync(agyDir)) {
    report(setJsonMcpEntry(path.join(agyDir, "mcp_config.json"), entry), "Antigravity legacy MCP");
    report(
      installTextFile(path.join(agyDir, "global_workflows", "voo.md"), VOO_SLASH_COMMAND_MD + `\n<!-- ${MANAGED} -->\n`),
      "Antigravity /voo workflow",
    );
    installed = true;
  }
  for (const bot of BOT_SUBAGENTS) {
    report(
      installTextFile(
        path.join(cfgDir, "skills", bot.slug, "SKILL.md"),
        renderSkill(bot.slug, `VOO Create ${bot.codename} Design Bot for the live VOO canvas.`, renderSubagentBody(bot)),
      ),
      `Antigravity ${bot.slug} skill`,
    );
  }
  return installed;
}

function uninstallAntigravity(report) {
  const { agyDir, cfgDir } = antigravityPaths();
  if (!fs.existsSync(agyDir) && !fs.existsSync(cfgDir)) return false;
  let removed = false;
  removed = report(removeJsonMcpEntry(path.join(cfgDir, "mcp_config.json")), "Antigravity MCP") || removed;
  removed = report(removeJsonMcpEntry(path.join(agyDir, "mcp_config.json")), "Antigravity legacy MCP") || removed;
  removed = report(removeTextFile(path.join(agyDir, "global_workflows", "voo.md")), "Antigravity /voo workflow") || removed;
  for (const bot of BOT_SUBAGENTS) {
    removed = report(removeTextFile(path.join(cfgDir, "skills", bot.slug, "SKILL.md")), `Antigravity ${bot.slug} skill`) || removed;
  }
  return removed;
}

function printHelp() {
  process.stdout.write(
    [
      "voo-create - Connect VOO Create canvas & Design Bot subagents to Claude Code, Codex, and Antigravity via MCP",
      "",
      "Usage:",
      "  npx -y voo-create install     Set up MCP stdio server, /voo command (Claude Code), $voo skill (Codex), and Design Bot subagents",
      "  npx -y voo-create uninstall   Remove only the entries and files created by voo-create",
      "  npx -y voo-create             Start the VOO MCP stdio server",
      "",
      "Manual setup:",
      "  Claude Code:  claude mcp add voo -- npx -y voo-create",
      "  Codex:        codex mcp add voo -- npx -y voo-create",
      "  Antigravity:  Add server \"voo\" with command \"npx\" and args [\"-y\", \"voo-create\"]",
      "",
      "Codex has no literal /voo command. It loads $CODEX_HOME/skills/voo/SKILL.md, so invoke",
      "the skill as $voo (or pick voo from the /skills menu); Claude Code uses /voo.",
      "The server defaults to standalone mode: one .voo file in the folder is opened,",
      "otherwise the current folder is the workspace and documents are created on demand.",
      "Set VOO_MCP_MODE=connected for the live canvas, or VOO_MCP_DOCUMENT to choose",
      "a document or workspace directory explicitly.",
      "In WSL, install and run Codex in the same environment; VOO Create must be reachable at",
      "127.0.0.1 (enable WSL mirrored networking when the app runs on Windows).",
      "",
      "Web companion canvas (no duplicate AI panel): https://voo.run/editor/?mcp=1",
      "",
    ].join("\n"),
  );
}

function report(result, label) {
  if (!result || result.ok === undefined) return false;
  if (result.ok) {
    if (result.removed === false) return false;
    process.stdout.write(`  ok  ${label}\n`);
    return true;
  }
  process.stdout.write(`  !!  ${label}: ${result.reason} (${result.file})\n`);
  return false;
}

function runInstall() {
  let entry;
  try {
    entry = mcpEntry();
    installRuntime();
    process.stdout.write(`  ok  runtime ${RUNTIME_DIR}\n`);
  } catch (error) {
    process.stdout.write(`voo-create install failed: ${error.message}\n`);
    process.exitCode = 1;
    return;
  }
  const installed = [
    installCodex(entry, report),
    installClaude(entry, report),
    installAntigravity(entry, report),
  ].filter(Boolean);
  if (installed.length === 0) {
    process.stdout.write("No supported CLI editor detected automatically.\n\n");
    printHelp();
    return;
  }
  process.stdout.write("\nDone. Restart your editor, then use /voo in Claude Code or $voo in Codex.\n");
  if (isWsl()) {
    process.stdout.write("WSL: keep Codex and VOO Create in the same network namespace (127.0.0.1) or enable mirrored networking.\n");
  }
}

function runUninstall() {
  let removed = [
    uninstallCodex(report),
    uninstallClaude(report),
    uninstallAntigravity(report),
  ].some(Boolean);
  if (fs.existsSync(RUNTIME_DIR)) {
    if (fs.existsSync(RUNTIME_MARKER)) {
      fs.rmSync(RUNTIME_DIR, { recursive: true, force: true });
      process.stdout.write(`  ok  runtime ${RUNTIME_DIR}\n`);
      removed = true;
    } else {
      process.stdout.write(`  !!  runtime: not created by voo-create (${RUNTIME_DIR})\n`);
    }
  }
  if (fs.existsSync(INSTALL_ROOT) && fs.readdirSync(INSTALL_ROOT).length === 0) {
    fs.rmdirSync(INSTALL_ROOT);
  }
  if (!removed) process.stdout.write("Nothing from voo-create was found.\n");
  else process.stdout.write("\nDone. Restart your editor to drop the voo MCP server.\n");
}

function standaloneSelected() {
  const mode = String(process.env.VOO_MCP_MODE || "").trim().toLowerCase();
  if (mode === "connected" || mode === "bridge") return false;
  if (mode === "standalone" || mode === "offline") return true;
  return Boolean(process.env.VOO_MCP_DOCUMENT || process.env.VOO_DOCUMENT);
}

function autoSelectStandaloneDocument() {
  if (process.env.VOO_MCP_DOCUMENT || process.env.VOO_DOCUMENT) return;
  const mode = String(process.env.VOO_MCP_MODE || "").trim().toLowerCase();
  if (mode === "connected" || mode === "bridge") return;
  const documents = (() => {
    try {
      return fs.readdirSync(process.cwd()).filter((name) => name.toLowerCase().endsWith(".voo"));
    } catch {
      return [];
    }
  })();
  if (documents.length === 1) {
    process.env.VOO_MCP_DOCUMENT = path.resolve(process.cwd(), documents[0]);
    return;
  }
  // Zero or several project documents: stand alone with the current folder as
  // the workspace. Nothing is created until a document is explicitly saved.
  if (!mode) process.env.VOO_MCP_MODE = "standalone";
}

const cmd = process.argv[2] || "mcp";
if (cmd === "-h" || cmd === "--help" || cmd === "help") {
  printHelp();
} else if (cmd === "install" || cmd === "--install") {
  runInstall();
} else if (cmd === "uninstall" || cmd === "--uninstall") {
  runUninstall();
} else {
  const engine = packagedEngine();
  if (engine && !process.env.VOO_MCP_ENGINE_BIN) process.env.VOO_MCP_ENGINE_BIN = engine;
  if (process.platform === "linux" && fs.existsSync(ENGINE_DIR)) {
    // Bundled engine libraries next to the binary; RUNPATH only covers direct deps.
    process.env.LD_LIBRARY_PATH = process.env.LD_LIBRARY_PATH
      ? `${ENGINE_DIR}:${process.env.LD_LIBRARY_PATH}`
      : ENGINE_DIR;
  }
  autoSelectStandaloneDocument();
  if (standaloneSelected() && !process.env.VOO_MCP_ENGINE_BIN) {
    process.stderr.write(
      `voo-create: no headless engine is available for ${process.platform}-${process.arch}. ` +
      "This package was built for another platform. Install a voo-create build for your platform, " +
      "or set VOO_MCP_ENGINE_BIN to a native voo-gpui-editor binary.\n",
    );
    process.exit(1);
  }
  if (!standaloneSelected()) {
    process.env.VOO_MCP_EMBED_BRIDGE ??= "1";
    process.env.VOO_MCP_AUTO_OPEN_CANVAS ??= "1";
  }
  await import("../scripts/mcp-server.mjs");
}

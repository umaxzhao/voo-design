/**
 * CLI binary detection, authentication checking, and IPC handler registration
 * for local CLI tools (Claude Code, OpenAI Codex, Google Antigravity, OpenCode).
 */

import { antigravityModelStatus } from "./antigravity_models.js";
import { execFileSync } from "node:child_process";
import { spawnCli } from "./cli_spawn.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CLI_BRIDGE_CHANNEL } from "../src/shared/cli_bridge_protocol.js";
import { registerCodexAgentIpc } from "./codex_agent_bridge.js";
import {
  installDshConnector,
  readDshStatus,
} from "./dsh_connector.js";

/** The harness is an external MCP client, not one of our spawnable CLIs. */
export const DSH_CLI_ID = "deepseek-harness";

export const CLI_DEFINITIONS = {
  claude: {
    names: ["claude"],
    defaultCmd: "claude",
    installCmd: "npm install -g @anthropic-ai/claude-code",
    loginCmd: "claude",
    docsUrl: "https://docs.anthropic.com/en/docs/agents-and-tools/claude-code/overview",
    defaultModel: "claude-opus-5-5",
  },
  codex: {
    names: ["codex"],
    defaultCmd: "codex",
    installCmd: "npm install -g @openai/codex",
    loginCmd: "codex login",
    docsUrl: "https://github.com/openai/codex",
    defaultModel: "gpt-6-astra",
  },
  antigravity: {
    names: ["agy", "antigravity"],
    defaultCmd: "agy",
    installCmd: "npm install -g @google/antigravity-cli",
    loginCmd: "agy login",
    docsUrl: "https://antigravity.google/cli",
    defaultModel: "gemini-2.5-pro",
  },
  opencode: {
    names: ["opencode"],
    defaultCmd: "opencode",
    installCmd: "npm install -g @opencode/cli",
    loginCmd: "opencode auth login",
    docsUrl: "https://opencode.ai/v2/docs/cli/commands/",
    defaultModel: "",
  },
  // DeepSeek Harness has no CLI of its own to look up: the desktop app plus a
  // DSH profile carrying the VOO connector plugin is the whole installation.
  // `checkCliStatus` special-cases this id and never spawns anything, so the
  // empty `names` list is deliberate — it must not fall through to the
  // generic "no binary, not installed" path.
  [DSH_CLI_ID]: {
    names: [],
    defaultCmd: "",
    installCmd: "",
    loginCmd: "",
    docsUrl: "https://github.com/deepseek-ai/deepseek-harness",
    defaultModel: "",
  },
};

const CLI_SEARCH_SUBDIRS = [
  ".nvm/current/bin",
  ".fnm/aliases/default/bin",
  ".asdf/shims",
  ".npm-global/bin",
  ".local/bin",
  ".local/share/pnpm",
  ".cargo/bin",
  ".bun/bin",
  ".volta/bin",
  ".yarn/bin",
  "Library/pnpm",
  ".claude/local",
  ".gemini/antigravity-cli/bin",
  "bin",
];

const CLI_SEARCH_ABSOLUTE = [
  "/usr/local/bin",
  "/opt/homebrew/bin",
  "/opt/homebrew/sbin",
  "/usr/bin",
  "/bin",
];

const CLI_BINARY_CACHE_TTL_MS = 2000;
const cliBinaryCache = new Map();
let cachedLoginShellDirs = null;

/**
 * The official Codex desktop package ships its own app-server CLI, which is
 * newer than an npm global install can be. Its location carries the package
 * version, so it is resolved from package metadata instead of a fixed path.
 */
const WINDOWS_CODEX_PACKAGE_NAME = "OpenAI.Codex";
const WINDOWS_CODEX_RELATIVE_PATHS = [
  ["app", "resources", "codex.exe"],
  ["resources", "codex.exe"],
  ["codex.exe"],
];
const WINDOWS_CODEX_CACHE_TTL_MS = 60_000;
let windowsCodexCache = { path: null, expiresAt: 0 };

export function clearCliBinaryCache() {
  cliBinaryCache.clear();
  cachedLoginShellDirs = null;
  windowsCodexCache = { path: null, expiresAt: 0 };
}

/**
 * Resolves the official Codex CLI bundled with the Windows desktop package.
 *
 * `Get-AppxPackage` is the installed package metadata: it follows package
 * updates and reports the real install location, including paths with spaces.
 * Any failure (PowerShell missing, package absent, restricted WindowsApps,
 * stale cache) simply returns null so the normal PATH search still runs.
 *
 * @param {{ platform?: string, execFile?: Function, fsImpl?: object, now?: () => number }} [options]
 * @returns {string|null}
 */
export function findWindowsCodexExecutable(options = {}) {
  const {
    platform = process.platform,
    execFile = execFileSync,
    fsImpl = fs,
    now = Date.now,
  } = options;
  if (platform !== "win32") return null;
  const current = now();
  if (windowsCodexCache.expiresAt > current) return windowsCodexCache.path;

  let found = null;
  try {
    const script = [
      "$ErrorActionPreference='SilentlyContinue'",
      `$p = Get-AppxPackage -Name '${WINDOWS_CODEX_PACKAGE_NAME}' | Sort-Object Version -Descending | Select-Object -First 1`,
      "if ($p -and $p.InstallLocation) { [Console]::Out.Write($p.InstallLocation) }",
    ].join("; ");
    const raw = execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      {
        encoding: "utf8",
        timeout: 2500,
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true,
      },
    );
    const installLocation = String(raw ?? "").trim();
    if (installLocation) {
      for (const parts of WINDOWS_CODEX_RELATIVE_PATHS) {
        const candidate = path.join(installLocation, ...parts);
        try {
          if (fsImpl.statSync(candidate).isFile()) {
            found = candidate;
            break;
          }
        } catch {
          // Try the next layout; the package may change its inner structure.
        }
      }
    }
  } catch {
    // WindowsApps unavailable: keep PATH/npm discovery as the fallback.
  }
  windowsCodexCache = { path: found, expiresAt: current + WINDOWS_CODEX_CACHE_TTL_MS };
  return found;
}

/** Reads custom npm global bin dirs from env or `~/.npmrc` (`prefix=...`). */
function npmPrefixBinDirs(env, userHome) {
  const dirs = [];
  const envPrefix = env.NPM_CONFIG_PREFIX || env.npm_config_prefix;
  if (typeof envPrefix === "string" && envPrefix.trim()) {
    dirs.push(path.join(envPrefix.trim(), "bin"));
  }
  try {
    const npmrc = path.join(userHome, ".npmrc");
    if (fs.existsSync(npmrc)) {
      const content = fs.readFileSync(npmrc, "utf8");
      const match = content.match(/^\s*prefix\s*=\s*(.+?)\s*$/m);
      if (match?.[1]) {
        const raw = match[1].replace(/^["']|["']$/g, "").replace(/^~(?=\/|$)/, userHome);
        if (raw) dirs.push(path.join(raw, "bin"));
      }
    }
  } catch {
    // Ignore unreadable ~/.npmrc
  }
  return dirs;
}

/**
 * macOS/Linux GUI apps (Electron) do not inherit user shell PATH customizations
 * from ~/.zshenv or ~/.zprofile. Probe the login shell PATH once and memoize it.
 */
function loginShellPathDirs(env) {
  if (process.platform === "win32") return [];
  if (cachedLoginShellDirs !== null) return cachedLoginShellDirs;
  const shell = env.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/sh");
  try {
    const raw = execFileSync(shell, ["-lc", 'printf "%s" "$PATH"'], {
      encoding: "utf8",
      timeout: 1500,
      stdio: ["ignore", "pipe", "ignore"],
    });
    cachedLoginShellDirs = raw
      .split(path.delimiter)
      .map((dir) => dir.trim())
      .filter(Boolean);
  } catch {
    cachedLoginShellDirs = [];
  }
  return cachedLoginShellDirs;
}

function cliBinaryCacheKey(names, options, env) {
  const opts = options || {};
  return JSON.stringify([
    names,
    opts.binPath ?? null,
    opts.searchDirs ?? null,
    env.HOME ?? null,
    env.PATH ?? null,
  ]);
}

/**
 * Finds a CLI binary path across common PATH and user locations.
 */
export function findCliBinary(names = [], options = {}) {
  const opts = options || {};
  if (opts.binPath && fs.existsSync(opts.binPath)) return opts.binPath;
  const env = opts.env || process.env;
  const binaryNames = Array.isArray(names)
    ? names.filter((n) => typeof n === "string" && Boolean(n.trim()))
    : (typeof names === "string" && Boolean(names.trim()) ? [names.trim()] : []);
  if (!binaryNames.length) return null;
  const key = cliBinaryCacheKey(binaryNames, opts, env);
  const cached = cliBinaryCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.binPath;

  const isWin = (opts.platform ?? process.platform) === "win32";
  const userHome = env.HOME || os.homedir();
  // Prefer the official bundled Codex CLI over an outdated npm shim. Only in
  // production (no injected env): tests pass a synthetic environment and must
  // not pick up the machine's real package. An injected package query is the
  // explicit opt-in used by the discovery tests.
  if (
    isWin &&
    binaryNames.includes("codex") &&
    (!opts.env || typeof opts.execFileSyncImpl === "function")
  ) {
    const bundled = findWindowsCodexExecutable({
      platform: opts.platform ?? process.platform,
      execFile: opts.execFileSyncImpl,
      fsImpl: opts.fsImpl,
    });
    if (bundled) {
      cliBinaryCache.set(key, {
        binPath: bundled,
        expiresAt: Date.now() + CLI_BINARY_CACHE_TTL_MS,
      });
      return bundled;
    }
  }
  const shellDirs = opts.env ? [] : loginShellPathDirs(env);
  const searchDirs = [
    ...new Set([
      ...(opts.searchDirs || []),
      ...CLI_SEARCH_ABSOLUTE,
      ...CLI_SEARCH_SUBDIRS.map((sub) => path.join(userHome, sub)),
      ...npmPrefixBinDirs(env, userHome),
      ...(env.PATH ? env.PATH.split(path.delimiter) : []),
      ...shellDirs,
    ]),
  ];

  let found = null;
  for (const name of binaryNames) {
    const exes = isWin
      ? [`${name}.cmd`, `${name}.exe`, `${name}.bat`, name]
      : [name];
    for (const dir of searchDirs) {
      if (!dir) continue;
      for (const exe of exes) {
        const full = path.join(dir, exe);
        try {
          if (fs.existsSync(full) && fs.statSync(full).isFile()) {
            found = full;
            break;
          }
        } catch {
          // ignore stat errors
        }
      }
      if (found) break;
    }
    if (found) break;
  }

  cliBinaryCache.set(key, {
    binPath: found,
    expiresAt: Date.now() + CLI_BINARY_CACHE_TTL_MS,
  });
  return found;
}

/**
 * Checks authentication credentials for a CLI tool.
 */
export async function checkCliAuth(cliId, binPath, options = {}) {
  if (typeof options.authCheck === "function") {
    return await options.authCheck(cliId, binPath);
  }
  const env = options.env || process.env;
  const userHome = env.HOME || os.homedir();

  if (cliId === "codex") {
    if (env.OPENAI_API_KEY || env.CODEX_API_KEY) {
      return { authenticated: true };
    }
    const codexHome = env.CODEX_HOME || path.join(userHome, ".codex");
    const authPath = path.join(codexHome, "auth.json");
    try {
      if (fs.existsSync(authPath)) {
        const content = fs.readFileSync(authPath, "utf8");
        const parsed = JSON.parse(content);
        const hasKey =
          typeof parsed.OPENAI_API_KEY === "string" &&
          parsed.OPENAI_API_KEY.trim().length > 0;
        const hasTokens =
          parsed.tokens &&
          (Boolean(parsed.tokens.access_token) ||
            Boolean(parsed.tokens.refresh_token) ||
            Boolean(parsed.tokens.id_token) ||
            (typeof parsed.tokens === "object" &&
              Object.keys(parsed.tokens).length > 0));
        if (hasKey || hasTokens) {
          return { authenticated: true };
        }
      }
    } catch {
      // fallback
    }
    return {
      authenticated: false,
      reason: "未检测到 Codex 登录凭据，请在终端运行 codex login",
    };
  }

  if (cliId === "claude") {
    if (env.ANTHROPIC_API_KEY) return { authenticated: true };
    const claudeCreds = path.join(userHome, ".claude", ".credentials.json");
    const claudeJson = path.join(userHome, ".claude.json");
    if (fs.existsSync(claudeCreds) || fs.existsSync(claudeJson)) {
      return { authenticated: true };
    }
    return { authenticated: false, reason: "请运行 claude 进行登录" };
  }

  if (cliId === "antigravity") {
    if (env.GEMINI_API_KEY) return { authenticated: true };
    const tokenPaths = [
      path.join(userHome, ".gemini", "antigravity-cli", "antigravity-oauth-token"),
      path.join(userHome, ".gemini", "oauth_creds.json"),
      path.join(userHome, ".gemini", "google_accounts.json"),
      path.join(userHome, ".gemini", "antigravity-cli", "auth.json"),
    ];
    if (tokenPaths.some((p) => fs.existsSync(p))) {
      return { authenticated: true };
    }
    return { authenticated: false, reason: "请运行 agy login 进行登录" };
  }

  return { authenticated: true };
}

/**
 * DeepSeek Harness status. Read-only: the app bundle and the DSH profiles are
 * inspected on disk, nothing is spawned and nothing is cached, so a plugin the
 * user just installed shows up on the very next call.
 */
function checkDshCliStatus(options = {}) {
  const opts = options || {};
  const dsh = readDshStatus({
    userDataDir: opts.userDataDir,
    home: opts.home,
    platform: opts.platform,
    env: opts.env,
    appPaths: opts.appPaths,
    dshHome: opts.dshHome,
  });
  const { appInstalled, pluginInstalled, appPath, installCommand } = dsh;
  const ready = appInstalled && pluginInstalled;
  let status = "not_installed";
  if (appInstalled) status = pluginInstalled ? "ready" : "unauthenticated";
  let reasonKey = null;
  let reason = null;
  if (!appInstalled) {
    reasonKey = "provider.cli.notInstalled";
    reason = "未检测到 DeepSeek Harness 应用";
  } else if (!pluginInstalled) {
    reasonKey = "agent.deepseek.pluginMissing";
    reason = "已检测到 DeepSeek Harness 应用，但未安装 VOO 插件";
  }
  return {
    status,
    installed: appInstalled,
    authenticated: pluginInstalled,
    ready,
    binPath: appPath,
    installCmd: installCommand,
    loginCmd: "",
    reasonKey,
    reason,
    dsh,
  };
}

/**
 * Checks a CLI tool's installation and authentication status.
 */
export async function checkCliStatus(cliId, options = {}) {
  const opts = options || {};
  if (cliId === DSH_CLI_ID) {
    return checkDshCliStatus(opts);
  }
  const def = CLI_DEFINITIONS[cliId];
  if (!def) {
    return {
      status: "not_installed",
      installed: false,
      authenticated: false,
      ready: false,
      binPath: null,
      installCmd: "",
      loginCmd: "",
      reasonKey: "provider.cli.unknown",
      reason: `Unknown CLI tool: ${cliId}`,
    };
  }

  const binPath = findCliBinary(def.names, opts);
  const defaultCmd = def.defaultCmd || cliId;
  const installCmd = def.installCmd || `npm install -g ${cliId}`;
  const loginCmd = def.loginCmd || `${defaultCmd} login`;

  if (!binPath) {
    return {
      status: "not_installed",
      installed: false,
      authenticated: false,
      ready: false,
      binPath: null,
      installCmd,
      loginCmd,
      reasonKey: "provider.cli.notInstalled",
      reason: `未检测到 ${cliId} CLI`,
    };
  }

  const authResult = await checkCliAuth(cliId, binPath, opts);
  if (!authResult.authenticated) {
    return {
      status: "unauthenticated",
      installed: true,
      authenticated: false,
      ready: false,
      binPath,
      installCmd,
      loginCmd,
      reasonKey: "provider.cli.unauthenticated",
      reason: authResult.reason || `${cliId} 已安装但未登录`,
    };
  }

  return {
    ...(cliId === "antigravity" && opts.includeModels
      ? await antigravityModelStatus(binPath)
      : {}),
    status: "ready",
    installed: true,
    authenticated: true,
    ready: true,
    binPath,
    installCmd,
    loginCmd,
    reasonKey: null,
    reason: null,
  };
}

export async function checkAllCliStatus(options = {}) {
  const opts = options || {};
  const result = {};
  for (const id of Object.keys(CLI_DEFINITIONS)) {
    result[id] = await checkCliStatus(id, opts);
  }
  return result;
}

import { isAuthorizedSender } from "./ipc_auth.js";
export { isAuthorizedSender };

const SAFE_MODEL_RE = /^[a-zA-Z0-9._-]+$/;

/**
 * Strictly validates and normalizes cwd. An empty cwd means the home directory.
 */
export function validateCwd(targetCwd) {
  if (targetCwd == null || targetCwd === "") {
    return { ok: true, cwd: os.homedir() };
  }
  if (typeof targetCwd !== "string") {
    return { ok: false, code: "cli.invalidCwd", detail: "type" };
  }
  if (targetCwd.includes("\0") || targetCwd.includes("\n") || targetCwd.includes("\r")) {
    return { ok: false, code: "cli.invalidCwd", detail: "controlChars" };
  }
  const resolved = path.resolve(targetCwd);
  try {
    if (!fs.existsSync(resolved)) {
      return { ok: false, code: "cli.cwdNotFound", detail: resolved };
    }
    if (!fs.statSync(resolved).isDirectory()) {
      return { ok: false, code: "cli.cwdNotDirectory", detail: resolved };
    }
  } catch (err) {
    return { ok: false, code: "cli.cwdAccessError", detail: String(err) };
  }
  return { ok: true, cwd: resolved };
}

/** An Error carrying an i18n-style code, so the IPC handler can report why. */
class ErrorCodeError extends Error {
  constructor(code, message) {
    super(String(message ?? code));
    this.name = "ErrorCodeError";
    this.code = code;
  }
}

/**
 * Runs one Codex turn through `codex exec` in non-interactive JSON mode.
 */
export async function runCodexExec(bin, { prompt, model, cwd }) {
  const args = [
    "exec",
    "--ephemeral",
    "--skip-git-repo-check",
    "-s",
    "read-only",
    "--json",
    ...(model ? ["-m", model] : []),
    // The prompt goes over stdin: on Windows the `.cmd` shim runs through
    // cmd.exe, and user text must never reach a command line.
    "-",
  ];

  return new Promise((resolve, reject) => {
    const child = spawnCli(bin, args, {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, NO_COLOR: "1" },
    });
    // `-` reads the prompt from stdin; closing it afterwards keeps codex from
    // waiting on the pipe.
    child.stdin.end(String(prompt ?? ""));

    let output = "";
    let errorOutput = "";
    child.stdout.on("data", (chunk) => {
      output += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      errorOutput += String(chunk);
    });
    child.on("error", (err) => reject(new ErrorCodeError("cli.notInstalled", err)));
    child.on("close", (code) => {
      if (code !== 0) {
        return reject(
          new ErrorCodeError(
            "cli.failed",
            errorOutput || `codex exited with code ${code}`,
          ),
        );
      }
      let text = "";
      for (const line of output.split("\n")) {
        if (!line.trim()) continue;
        try {
          const frame = JSON.parse(line);
          if (
            frame.type === "item.completed" &&
            frame.item?.type === "agent_message" &&
            frame.item.text
          ) {
            text += frame.item.text;
          }
        } catch {}
      }
      if (!text.trim()) {
        if (output.trim()) {
          resolve(output.trim());
        } else {
          reject(new ErrorCodeError("cli.noOutput", errorOutput));
        }
      } else {
        resolve(text);
      }
    });
  });
}

/**
 * Runs one Codex turn through `codex mcp-server` over stdio and returns its text.
 * Falls back to `codex exec` if MCP initialize times out or is unsupported.
 *
 * @returns {Promise<string>} the assistant's text answer.
 */
export async function runCodexMcpSession(bin, { prompt, model, cwd }) {
  const { createMcpClient, codexSessionArgs, textFromToolResult } =
    await import("../src/shared/mcp_client.js");

  const child = spawnCli(bin, ["mcp-server"], {
    cwd,
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, NO_COLOR: "1" },
  });

  const client = createMcpClient({
    write: (line) => {
      try {
        child.stdin.write(line + "\n");
      } catch {}
    },
    onEvent: () => {},
  });

  child.stdout.on("data", (chunk) => {
    client.feed(String(chunk));
  });

  let errorOutput = "";
  child.stderr.on("data", (chunk) => {
    errorOutput += String(chunk);
  });

  child.on("close", () => {
    client.close();
  });

  const spawnError = new Promise((_resolve, reject) => {
    child.on("error", (err) =>
      reject(new ErrorCodeError("cli.notInstalled", err)),
    );
  });

  try {
    await Promise.race([
      spawnError,
      new Promise((resolve) => child.once("spawn", resolve)),
    ]);

    await client.call(
      "initialize",
      {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "voo", version: "1" },
      },
      undefined,
      2000,
    );

    const result = await client.call(
      "tools/call",
      {
        name: "codex",
        arguments: codexSessionArgs({ prompt, cwd, model }),
      },
      undefined,
      15000,
    );

    const text = textFromToolResult(result);
    if (!text) {
      throw new ErrorCodeError("cli.noOutput", errorOutput);
    }
    return text;
  } catch (error) {
    if (error?.code === "cli.notInstalled") throw error;
    // Fall back to direct codex exec execution when MCP server is unsupported or timed out
    return await runCodexExec(bin, { prompt, model, cwd });
  } finally {
    client.close();
    try {
      child.kill("SIGKILL");
    } catch {
      // already gone
    }
  }
}

/**
 * Registers the CLI channels. The agent sessions (connect, advance, cancel)
 * come from codex_agent_bridge, which needs the app object and an authorization
 * check; the loopback bridge passes its own check because its origin is
 * verified once at the WebSocket upgrade.
 *
 * @param {object} ipcMain
 * @param {{ app?: object, isAuthorized?: (event: object) => boolean }} [options]
 * @returns {{ dispose: () => Promise<void> }}
 */
export function registerLocalCliIpc(ipcMain, { app = {}, isAuthorized = isAuthorizedSender } = {}) {
  /**
   * Electron's real userData directory wins over anything a caller passes:
   * the browser bridge has no app, so it keeps the platform default.
   */
  function resolveUserDataDir(options) {
    try {
      const fromApp = app?.getPath?.("userData");
      if (typeof fromApp === "string" && fromApp) return fromApp;
    } catch {
      // no Electron app here (loopback bridge, tests)
    }
    return options?.userDataDir;
  }

  ipcMain.handle(CLI_BRIDGE_CHANNEL.CHECK_ALL, async (_event, options) => {
    return await checkAllCliStatus({
      ...(options || {}),
      userDataDir: resolveUserDataDir(options),
    });
  });

  ipcMain.handle("voo:cli-status", async (_event, cliId, options) => {
    return await checkCliStatus(cliId, {
      ...(options || {}),
      userDataDir: resolveUserDataDir(options),
    });
  });

  /** Detection only — what the first-run panel renders. */
  ipcMain.handle(CLI_BRIDGE_CHANNEL.DSH_STATUS, async (_event, options) => {
    const opts = options || {};
    return readDshStatus({
      home: opts.home,
      platform: opts.platform,
      env: opts.env,
      appPaths: opts.appPaths,
      dshHome: opts.dshHome,
      userDataDir: resolveUserDataDir(opts),
    });
  });

  /**
   * One-click install: build the connector into userData, then `dsh plugin add`.
   * The repository root is resolved on this side only; a renderer cannot point
   * the installer at a directory of its choosing.
   */
  ipcMain.handle(CLI_BRIDGE_CHANNEL.DSH_INSTALL, async (event, options) => {
    if (!isAuthorized(event)) {
      return { ok: false, code: "cli.unauthorizedSender" };
    }
    const repoRoot =
      process.env.VOO_REPO_ROOT || app?.getAppPath?.() || process.cwd();
    return await installDshConnector({
      repoRoot,
      userDataDir: resolveUserDataDir(options),
    });
  });

  /**
   * Runs a headless text turn. Only Codex serves an MCP server, so other CLIs
   * are refused rather than routed through a different transport.
   */
  ipcMain.handle("voo:cli-run-text", async (event, cliId, { prompt, model, cwd } = {}) => {
    if (!isAuthorized(event)) {
      return { ok: false, code: "cli.unauthorizedSender" };
    }
    if (cliId !== "codex") {
      return { ok: false, code: "cli.mcpUnsupported", detail: cliId };
    }
    const bin = findCliBinary(CLI_DEFINITIONS.codex.names);
    if (!bin) {
      return { ok: false, code: "cli.notInstalled", detail: cliId };
    }
    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      return { ok: false, code: "cli.emptyPrompt" };
    }
    if (model != null && (typeof model !== "string" || !SAFE_MODEL_RE.test(model))) {
      return { ok: false, code: "cli.invalidModel", detail: String(model) };
    }
    const cwdResult = validateCwd(cwd);
    if (!cwdResult.ok) {
      return { ok: false, code: cwdResult.code, detail: cwdResult.detail };
    }
    try {
      const text = await runCodexMcpSession(bin, { prompt, model, cwd: cwdResult.cwd });
      return { ok: true, text };
    } catch (error) {
      return {
        ok: false,
        code: error?.code ?? "cli.failed",
        detail: String(error?.message || error || ""),
      };
    }
  });

  return registerCodexAgentIpc({
    ipcMain,
    app,
    findBinary: () => findCliBinary(["codex"]),
    findClaudeBinary: () => findCliBinary(["claude"]),
    findAntigravityBinary: () => findCliBinary(["agy", "antigravity"]),
    isAuthorized,
  });
}
